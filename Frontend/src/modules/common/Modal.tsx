import type { CSSProperties, FormEvent, ReactNode } from 'react'

type ModalProps = {
  children: ReactNode
  onClose: () => void
  maxWidth?: number | string
  /** Renderiza el contenedor como formulario (para enviar con Enter). */
  as?: 'div' | 'form'
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void
  ariaLabel?: string
  className?: string
}

/**
 * Contenedor común de modales: fondo, tarjeta, botón de cierre y bloqueo del
 * click interno. Evita repetir la misma estructura en cada formulario.
 */
export function Modal({ children, onClose, maxWidth = 520, as = 'div', onSubmit, ariaLabel, className = '' }: ModalProps) {
  const style: CSSProperties = { width: '100%', maxWidth }
  const body = (
    <>
      <button type="button" className="modal-close-btn" onClick={onClose} title="Cerrar" aria-label="Cerrar">
        <span className="material-icons" style={{ fontSize: 18 }}>close</span>
      </button>
      {children}
    </>
  )

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={ariaLabel}>
      {as === 'form' ? (
        <form className={`modal ${className}`.trim()} style={style} onSubmit={onSubmit} noValidate onClick={(event) => event.stopPropagation()}>
          {body}
        </form>
      ) : (
        <div className={`modal ${className}`.trim()} style={style} onClick={(event) => event.stopPropagation()}>
          {body}
        </div>
      )}
    </div>
  )
}

type ModalHeaderProps = {
  title: string
  subtitle?: string
  icon?: string
}

/** Encabezado consistente para todos los modales. */
export function ModalHeader({ title, subtitle, icon }: ModalHeaderProps) {
  return (
    <header className="modal-head">
      {icon && <span className="modal-head__icon material-icons" aria-hidden="true">{icon}</span>}
      <div className="modal-head__text">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </header>
  )
}

type AlertKind = 'error' | 'success' | 'info'

type AlertProps = {
  kind?: AlertKind
  children: ReactNode
  className?: string
}

/** Mensaje de estado reutilizable (error, éxito o información). */
export function Alert({ kind = 'error', children, className = '' }: AlertProps) {
  const icon = kind === 'error' ? 'warning' : kind === 'success' ? 'check_circle' : 'info'
  const base = kind === 'error' ? 'login-error' : kind === 'success' ? 'login-success' : 'modal-info'
  return (
    <div
      className={`${base} modal-alert ${className}`.trim()}
      role={kind === 'error' ? 'alert' : 'status'}
    >
      <span className={`${kind === 'error' ? 'error-icon' : 'success-icon'} modal-alert__icon`} aria-hidden="true">
        <span className="material-icons" style={{ fontSize: 18 }}>{icon}</span>
      </span>
      <div className={kind === 'error' ? 'error-content' : 'success-content'}>{children}</div>
    </div>
  )
}
