import { useRef, useState } from 'react'
import { authApi } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { useAuth } from './AuthContext'
import { Brand } from '../layout/AppLayout'
import { navigate } from '../navigation'

export function MfaPage() {
  const [code, setCode] = useState<string[]>(Array(5).fill(''))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const inputs = useRef<Array<HTMLInputElement | null>>([])
  const { login } = useAuth()
  const email = sessionStorage.getItem('mfa_email') ?? ''

  const update = (index: number, value: string) => {
    const digit = value.slice(-1).toUpperCase()
    const next = [...code]
    next[index] = digit
    setCode(next)
    if (error) setError('')
    if (digit && index < 4) {
      inputs.current[index + 1]?.focus()
    }
  }

  async function verify() {
    setError('')
    const fullCode = code.join('').trim()
    if (fullCode.length < 5) {
      setError('Por favor completa los 5 dígitos del código de verificación.')
      return
    }

    if (!email) {
      setError('No se encontró una sesión activa. Regresa al inicio de sesión.')
      return
    }

    setSubmitting(true)
    try {
      const result = await authApi.validateMfa(email, fullCode)
      login(result.data.user, result.data.access_token)
      
      // Redirigir según flags de onboarding
      if (result.data.must_complete_profile) {
        navigate('/completar-perfil')
      } else if (result.data.must_change_password) {
        navigate('/cambiar-contrasena')
      } else {
        navigate('/dashboard')
      }
    } catch (reason: unknown) {
      setError(
        getFriendlyErrorMessage(
          reason,
          'El código de verificación es incorrecto o ha expirado. Por favor inténtalo nuevamente.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mfa-page">
      <aside className="mfa-aside">
        <Brand />
        <h1>
          Tu seguridad es nuestra <span>prioridad.</span>
        </h1>
        <p>
          Estamos verificando tu identidad para proteger la integridad de tus datos financieros y
          registros de clientes.
        </p>
      </aside>

      <main className="mfa-main">
        <div className="mfa-box">
          <button className="back" onClick={() => navigate('/login')}>
            ← &nbsp; Volver al inicio de sesión
          </button>
          <h1>Verificación de dos pasos</h1>
          <p>Hemos enviado un código de acceso a tu correo electrónico{email ? `: ${email}` : '.'}</p>

          <section className="mfa-panel">
            <b>⌚ &nbsp; Ingresa el código</b>
            <p>El código es válido por 5 minutos.</p>

            <div className="otp">
              {code.map((item, index) => (
                <input
                  key={index}
                  ref={(element) => {
                    inputs.current[index] = element
                  }}
                  value={item}
                  maxLength={1}
                  disabled={submitting}
                  onChange={(event) => update(index, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Backspace' && !code[index] && index > 0) {
                      inputs.current[index - 1]?.focus()
                    }
                    if (event.key === 'Enter') {
                      void verify()
                    }
                  }}
                />
              ))}
            </div>

            <button className="btn primary" onClick={verify} disabled={submitting}>
              {submitting ? 'Verificando código...' : 'Verificar y Acceder'} &nbsp; →
            </button>

            {error && (
              <div className="login-error" role="alert">
                <span className="error-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
            </span>
                <div className="error-content">{error}</div>
              </div>
            )}
          </section>

          <p className="mfa-hint">
            ¿No recibiste el código? &nbsp;<b>Revisa tu bandeja de entrada o spam</b>
          </p>
        </div>
      </main>
    </div>
  )
}
