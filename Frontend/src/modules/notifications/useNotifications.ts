import { useCallback, useEffect, useRef, useState } from 'react'
import { notificationsApi, type Notification } from '../../api/api'
import { useAuth } from '../auth/AuthContext'

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

/** Convierte la base HTTP en WS y añade el token como query (el WS no admite cabeceras). */
function socketUrl(token: string): string {
  const base = API_URL.replace(/^http/, 'ws').replace(/\/$/, '')
  return `${base}/ws/notifications?token=${encodeURIComponent(token)}`
}

type WithId = Notification & { _id: string }

function withId(notification: Notification): WithId {
  return { ...notification, _id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` }
}

/**
 * Notificaciones en vivo por WebSocket.
 *
 * Al montar hace una carga inicial (para no perder avisos previos a la conexión)
 * y luego abre el canal `/ws/notifications`. Si la conexión cae, reintenta con
 * backoff exponencial y envía un «ping» periódico para mantenerla viva.
 */
export function useNotifications() {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState<WithId[]>([])
  const [unread, setUnread] = useState(0)
  const [connected, setConnected] = useState(false)
  const socketRef = useRef<WebSocket | null>(null)
  const retryRef = useRef(0)

  const push = useCallback((notification: Notification) => {
    setNotifications((prev) => {
      // Evita duplicar el mismo aviso (p. ej. el que devuelve la carga inicial).
      if (prev.some((n) => n.titulo === notification.titulo && n.mensaje === notification.mensaje)) {
        return prev
      }
      return [withId(notification), ...prev].slice(0, 40)
    })
    setUnread((n) => n + 1)
  }, [])

  // Carga inicial: reconcilia el estado aunque el WS no estuviera conectado.
  useEffect(() => {
    if (!user) return
    let active = true
    notificationsApi
      .get()
      .then((res) => {
        if (!active) return
        const iniciales = res.data.notifications.map(withId)
        setNotifications(iniciales)
        // Todo lo que ya está en la bandeja cuenta como no leído hasta que el
        // usuario abra el panel; así el punto rojo refleja su contenido real.
        setUnread(iniciales.length)
      })
      .catch(() => {
        /* El canal en vivo sigue siendo la fuente principal. */
      })
    return () => {
      active = false
    }
  }, [user?.id_usuario])

  const markAllRead = useCallback(() => setUnread(0), [])
  const clear = useCallback(() => setNotifications([]), [])

  useEffect(() => {
    if (!user) return
    let disposed = false
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      const token = localStorage.getItem('bolfitness_token')
      if (!token) return
      const socket = new WebSocket(socketUrl(token))
      socketRef.current = socket

      socket.onopen = () => {
        retryRef.current = 0
        setConnected(true)
        heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send('ping')
        }, 25000)
      }

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data)
          if (data?.type === 'notification' && data.notification) push(data.notification as Notification)
        } catch {
          /* Mensajes no JSON (p. ej. pong) se ignoran. */
        }
      }

      socket.onclose = () => {
        setConnected(false)
        if (heartbeat) clearInterval(heartbeat)
        if (disposed) return
        // Backoff exponencial acotado: 1s, 2s, 4s… hasta 15s.
        const delay = Math.min(15000, 1000 * 2 ** retryRef.current)
        retryRef.current += 1
        reconnectTimer = setTimeout(connect, delay)
      }

      socket.onerror = () => socket.close()
    }

    connect()

    return () => {
      disposed = true
      if (heartbeat) clearInterval(heartbeat)
      if (reconnectTimer) clearTimeout(reconnectTimer)
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [user?.id_usuario, push])

  return { notifications, unread, connected, markAllRead, clear }
}
