import { useEffect, useState, type FormEvent } from 'react'
import { authApi } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { Brand } from '../layout/AppLayout'
import { navigate } from '../navigation'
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

export function LoginPage() {
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [bootstrap, setBootstrap] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    authApi
      .setupStatus()
      .then((result) => setBootstrap(!result.data.has_users))
      .catch((err) => {
        setError(getFriendlyErrorMessage(err, 'No se pudo verificar el estado del servidor. Revisa tu conexión.'))
      })
  }, [])

  const handleEmailChange = (val: string) => {
    setEmail(val)
    if (error) setError('')
  }

  const handlePasswordChange = (val: string) => {
    setPassword(val)
    if (error) setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setSuccess('')

    const cleanEmail = email.trim()
    if (!cleanEmail) {
      setError('Por favor ingresa tu correo electrónico.')
      return
    }

    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Por favor ingresa un correo electrónico válido.')
      return
    }

    if (!password) {
      setError('Por favor ingresa tu contraseña.')
      return
    }

    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.')
      return
    }

    setSubmitting(true)
    try {
      if (bootstrap) {
        await authApi.bootstrapAdmin({
          nombre: 'Administrador',
          apellido: 'Bolivia Fitness',
          email: cleanEmail,
          password,
          id_rol: 1,
        })
        const result = await authApi.login(cleanEmail, password)
        setBootstrap(false)
        login(result.data.user, result.data.access_token)
        navigate('/dashboard')
      } else {
        const result = await authApi.login(cleanEmail, password)
        login(result.data.user, result.data.access_token)
        navigate('/dashboard')
      }
    } catch (reason: unknown) {
      setError(
        getFriendlyErrorMessage(
          reason,
          bootstrap
            ? 'No se pudo crear el administrador inicial. Verifica los datos.'
            : 'Error al iniciar sesión. Verifica tus credenciales.',
        ),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <section className="login-card">
        <Brand />
        <div className="accent-line" />
        <h1>{bootstrap ? 'Configura la cuenta principal' : 'Acceso al Sistema'}</h1>
        <p>
          {bootstrap
            ? 'No existen usuarios registrados. Crea el primer administrador del sistema.'
            : 'Ingrese sus credenciales para gestionar ventas, inventario y clientes.'}
        </p>

        <form className="login-form" onSubmit={submit} noValidate>
          <label>
            CORREO ELECTRÓNICO
            <input
              type="email"
              value={email}
              onChange={(e) => handleEmailChange(e.target.value)}
              placeholder="admin@boliviafitness.com"
              autoComplete="email"
              disabled={submitting}
              required
            />
          </label>

          <label>
            CONTRASEÑA
            <div className="password-field-wrapper">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => handlePasswordChange(e.target.value)}
                placeholder="••••••••"
                autoComplete={bootstrap ? 'new-password' : 'current-password'}
                disabled={submitting}
                minLength={8}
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

          <button className="btn primary" type="submit" disabled={submitting}>
            {submitting
              ? bootstrap
                ? 'Creando administrador...'
                : 'Iniciando sesión...'
              : bootstrap
                ? 'Crear administrador'
                : 'Iniciar Sesión'}{' '}
            &nbsp; →
          </button>

          {error && (
            <div className="login-error" role="alert">
              <span className="error-icon" aria-hidden="true">
                <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
              </span>
              <div className="error-content">{error}</div>
            </div>
          )}

          {success && (
            <div className="login-success" role="status">
              <span className="success-icon" aria-hidden="true">
                <span className="material-icons" style={{ fontSize: 18 }}>check_circle</span>
              </span>
              <div className="success-content">{success}</div>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
