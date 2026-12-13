import { useEffect, useState } from 'react'
import { navigate } from '../navigation'
import { useNotifications } from './useNotifications'

const SEVERITY_ICON: Record<string, string> = {
  critica: 'error',
  advertencia: 'warning',
  info: 'notifications',
}

const SEVERITY_COLOR: Record<string, string> = {
  critica: '#dc2626',
  advertencia: '#d97706',
  info: '#2563eb',
}

/**
 * Campana de notificaciones. El punto rojo aparece cuando hay uno o más avisos
 * en la bandeja y se apaga cuando el usuario los lee (al abrir el panel).
 */
export function NotificationBell() {
  const { notifications, unread, markAllRead } = useNotifications()
  const [open, setOpen] = useState(false)

  const toggle = () => setOpen((prev) => !prev)

  // Mientras el panel está abierto los avisos cuentan como leídos.
  useEffect(() => {
    if (open) markAllRead()
  }, [open, notifications.length, markAllRead])

  return (
    <div className="notif">
      <button
        type="button"
        className="notification notif__trigger"
        onClick={toggle}
        title="Notificaciones"
        aria-label="Notificaciones"
      >
        <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle' }}>notifications_none</span>
        {unread > 0 && <span className="notif__badge">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {open && (
        <>
          <div className="notif__backdrop" onClick={() => setOpen(false)} />
          <div className="notif__panel" role="dialog" aria-label="Notificaciones">
            <div className="notif__panel-head">
              <b>Notificaciones</b>
            </div>
            {notifications.length === 0 ? (
              <div className="notif__empty">
                <span className="material-icons" style={{ fontSize: 32, color: '#c9bfae' }}>notifications_off</span>
                <p>No tienes notificaciones.</p>
              </div>
            ) : (
              <ul className="notif__list">
                {notifications.map((n) => (
                  <li key={n._id}>
                    <button
                      type="button"
                      className="notif__item"
                      onClick={() => {
                        setOpen(false)
                        if (n.accion) navigate(n.accion)
                      }}
                    >
                      <span className="material-icons notif__icon" style={{ color: SEVERITY_COLOR[n.severidad] ?? '#2563eb' }}>
                        {SEVERITY_ICON[n.severidad] ?? 'notifications'}
                      </span>
                      <span className="notif__text">
                        <strong>{n.titulo}</strong>
                        <small>{n.mensaje}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  )
}
