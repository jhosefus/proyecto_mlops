import { useState, type FormEvent } from 'react'
import { authApi } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { useAuth } from './AuthContext'

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function EyeOffIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" x2="22" y1="2" y2="22" />
    </svg>
  )
}

/** Mismas reglas que API/config/security.py → validate_password_strength */
function checkRules(p: string, c: string) {
  return {
    length:    p.length >= 8,
    upper:     /[A-Z]/.test(p),
    lower:     /[a-z]/.test(p),
    digit:     /[0-9]/.test(p),
    special:   /[@#$%&*!?_.-]/.test(p),
    match:     p.length > 0 && p === c,
  }
}

export function ForcePasswordModal() {
  const { updateUser, logout } = useAuth()
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const rules = checkRules(newPassword, confirmPassword)
  const allMet = Object.values(rules).every(Boolean)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setSuccess('')

    if (!allMet) {
      setError('Tu nueva contraseña no cumple con todos los requisitos de seguridad.')
      return
    }

    setSubmitting(true)
    try {
      await authApi.changeFirstPassword(newPassword)
      setSuccess('¡Contraseña actualizada exitosamente! Accediendo a tu panel...')
      setTimeout(() => {
        updateUser({ must_change_password: false })
      }, 900)
    } catch (err: unknown) {
      setError(
        getFriendlyErrorMessage(
          err,
          'No se pudo actualizar la contraseña. Asegúrate de cumplir con los requisitos mínimos de seguridad.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  const Req = ({ met, label }: { met: boolean; label: string }) => (
    <span className={met ? 'req-met' : 'req-pending'}>
      <span className="material-icons" style={{ fontSize: 13, verticalAlign: 'middle' }}>
        {met ? 'check_circle' : 'radio_button_unchecked'}
      </span>{' '}
      {label}
    </span>
  )

  return (
    <div className="force-password-overlay" role="dialog" aria-modal="true" aria-labelledby="force-pass-title">
      <div className="force-password-card">
        <div className="force-password-header">
          <div className="security-icon-badge">
            <span className="material-icons" style={{ fontSize: 22 }}>lock</span>
          </div>
          <h2 id="force-pass-title">Cambio Obligatorio de Contraseña</h2>
          <p className="force-password-desc">
            Entraste con una contraseña temporal. Por seguridad, crea una contraseña propia
            antes de continuar.
          </p>
        </div>

        {error && (
          <div className="login-error" role="alert" style={{ marginBottom: 16 }}>
            <span className="error-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
            </span>
            <div className="error-content">{error}</div>
          </div>
        )}

        {success && (
          <div className="login-success" role="status" style={{ marginBottom: 16 }}>
            <span className="success-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>check_circle</span>
            </span>
            <div className="success-content">{success}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <label className="force-label">
            NUEVA CONTRASEÑA
            <div className="password-field-wrapper">
              <input
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value)
                  if (error) setError('')
                }}
                placeholder="Mínimo 8 caracteres"
                disabled={submitting}
                minLength={8}
                autoFocus
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                tabIndex={-1}
              >
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
          </label>

          <label className="force-label" style={{ marginTop: 14 }}>
            CONFIRMAR NUEVA CONTRASEÑA
            <div className="password-field-wrapper">
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value)
                  if (error) setError('')
                }}
                placeholder="Repite tu nueva contraseña"
                disabled={submitting}
                minLength={8}
                required
              />
            </div>
          </label>

          {/* Checklist de requisitos en tiempo real */}
          <div className="password-requirements">
            <Req met={rules.length}  label="Al menos 8 caracteres" />
            <Req met={rules.upper}   label="Al menos una mayúscula (A-Z)" />
            <Req met={rules.lower}   label="Al menos una minúscula (a-z)" />
            <Req met={rules.digit}   label="Al menos un número (0-9)" />
            <Req met={rules.special} label="Al menos un símbolo (@#$%&*!?_.−)" />
            <Req met={rules.match}   label="Las contraseñas coinciden" />
          </div>

          <div className="button-row" style={{ marginTop: 24 }}>
            <button
              type="button"
              className="btn"
              onClick={logout}
              disabled={submitting}
              title="Cerrar sesión y salir"
            >
              Cancelar y Salir
            </button>
            <button
              type="submit"
              className="btn primary"
              style={{ flex: 1 }}
              disabled={submitting || !allMet}
            >
              {submitting ? 'Guardando contraseña...' : 'Actualizar y Continuar'} &nbsp; →
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
