import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

/**
 * Cola global de carga de imágenes.
 *
 * Mantiene a lo sumo `MAX_CONCURRENT` descargas simultáneas para que una rejilla
 * con muchas fotos no dispare todas las peticiones a la vez (evita el lag). Cada
 * `QueuedImage` sólo entra en la cola cuando está a punto de entrar en pantalla.
 */
const MAX_CONCURRENT = 4
let active = 0
const pending: Array<() => void> = []

function pump() {
  while (active < MAX_CONCURRENT && pending.length > 0) {
    const task = pending.shift()
    if (!task) break
    active += 1
    task()
  }
}

function schedule(task: () => void) {
  pending.push(task)
  pump()
}

function freeSlot() {
  if (active > 0) active -= 1
  pump()
}

type QueuedImageProps = {
  /** URL resuelta de la imagen, o null/'' si no hay foto. */
  src: string | null
  alt: string
  className?: string
  style?: CSSProperties
  /** Se muestra mientras la imagen espera en la cola o si falla la carga. */
  placeholder?: ReactNode
}

export function QueuedImage({ src, alt, className, style, placeholder }: QueuedImageProps) {
  const [visible, setVisible] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const hostRef = useRef<HTMLSpanElement>(null)

  // Diferir la carga hasta que la tarjeta esté cerca del viewport.
  useEffect(() => {
    if (visible || !src) return
    const node = hostRef.current
    if (!node || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: '250px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [src, visible])

  // Cargar a través de la cola (con máximo de descargas concurrentes).
  useEffect(() => {
    if (!src) {
      setStatus('failed')
      return
    }
    if (!visible) return
    let cancelled = false
    setStatus('loading')
    schedule(() => {
      if (cancelled) {
        freeSlot()
        return
      }
      const image = new Image()
      image.decoding = 'async'
      image.onload = () => {
        freeSlot()
        if (!cancelled) setStatus('ready')
      }
      image.onerror = () => {
        freeSlot()
        if (!cancelled) setStatus('failed')
      }
      image.src = src
    })
    return () => {
      cancelled = true
    }
  }, [src, visible])

  return (
    <span ref={hostRef} className={className} style={style} data-state={status}>
      {status === 'ready' && src ? (
        <img src={src} alt={alt} loading="lazy" decoding="async" />
      ) : (
        placeholder ?? <span className="queued-image__skeleton" aria-hidden="true" />
      )}
    </span>
  )
}
