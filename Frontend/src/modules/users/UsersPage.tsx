import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { type RoleId, usersApi } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { useAuth } from '../auth/AuthContext'
import { AppLayout } from '../layout/AppLayout'
import { Alert, Modal, ModalHeader } from '../common/Modal'

type User = {
  id_usuario: number
  nombre: string
  apellido: string
  email: string
  id_rol: RoleId
  estado: boolean
  ultimo_login?: string
  telefono?: string
}

const roles: Record<RoleId, string> = {
  1: 'Administrador',
  2: 'Cajas',
  3: 'Inventario',
  4: 'Cliente',
}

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

export function UsersPage() {
  const { user: actor } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [modal, setModal] = useState<User | null | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      setUsers((await usersApi.list()).data)
    } catch (e) {
      setNotice(getFriendlyErrorMessage(e, 'No se pudo cargar la lista de usuarios.'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const visible = useMemo(
    () =>
      users.filter(
        (u) =>
          (role === 'all' || u.id_rol === Number(role)) &&
          `${u.nombre} ${u.apellido} ${u.email}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [users, query, role],
  )

  const deactivate = async (u: User) => {
    if (!confirm(`¿Desactivar a ${u.nombre}? Su historial se conservará.`)) return
    try {
      await usersApi.deactivate(u.id_usuario)
      setNotice(`${u.nombre} fue desactivado correctamente.`)
      await load()
    } catch (e) {
      setNotice(getFriendlyErrorMessage(e, 'No se pudo desactivar el usuario.'))
    }
  }

  const save = async (data: Record<string, unknown>) => {
    if (modal) {
      await usersApi.update(modal.id_usuario, data)
      setNotice('Usuario actualizado correctamente.')
    } else {
      await usersApi.create(data)
      setNotice('Usuario creado correctamente.')
    }
    setModal(undefined)
    await load()
  }

  return (
    <AppLayout>
      <div className="page">
        <div className="section-title">
          <div>
            <h1>Gestión de usuarios</h1>
            <p>Administradores, empleados y clientes del sistema.</p>
          </div>
          <button className="btn primary" onClick={() => setModal(null)}>
            ＋ &nbsp; Nuevo usuario
          </button>
        </div>

        <div className="users-toolbar">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="⌕  Buscar por nombre o correo..."
          />
          <select className="filter" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="all">Todos los roles</option>
            {Object.entries(roles).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {notice && (
          <div className="login-success" style={{ marginTop: 16 }}>
            <span className="success-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>check_circle</span>
            </span>
            <div className="success-content">{notice}</div>
          </div>
        )}

        <section className="user-layout">
          <article className="card">
            <table className="user-table">
              <thead>
                <tr>
                  <th>USUARIO</th>
                  <th>ROL</th>
                  <th>ESTADO</th>
                  <th>ÚLTIMO ACCESO</th>
                  <th>ACCIONES</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5}>Cargando usuarios...</td>
                  </tr>
                ) : visible.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: '#777' }}>
                      No se encontraron usuarios.
                    </td>
                  </tr>
                ) : (
                  visible.map((u) => (
                    <tr key={u.id_usuario}>
                      <td>
                        <div className="user-name">
                          <span className="avatar">{`${u.nombre[0] || ''}${u.apellido[0] || ''}`}</span>
                          <span>
                            {u.nombre} {u.apellido}
                            <small style={{ display: 'block', color: '#77716c', fontWeight: 500 }}>
                              {u.email}
                            </small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`role-badge role-${['', 'admin', 'cajas', 'inventario', 'cliente'][u.id_rol]
                            }`}
                        >
                          {roles[u.id_rol]}
                        </span>
                      </td>
                      <td>
                        <span className="state-badge">Activo</span>
                      </td>
                      <td>
                        {u.ultimo_login
                          ? new Date(u.ultimo_login).toLocaleDateString()
                          : 'Sin acceso'}
                      </td>
                      <td>
                        <div className="actions">
                          <button className="icon-btn" onClick={() => setModal(u)} title="Editar usuario">
                            <span className="material-icons" style={{ fontSize: 16 }}>edit</span>
                          </button>
                          <button
                            className="icon-btn"
                            disabled={u.id_usuario === actor?.id_usuario}
                            onClick={() => void deactivate(u)}
                            title={
                              u.id_usuario === actor?.id_usuario
                                ? 'No puedes desactivarte a ti mismo'
                                : 'Desactivar usuario'
                            }
                          >
                            <span className="material-icons" style={{ fontSize: 16 }}>backspace</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </article>

          <aside className="card side-card">
            <h3>Roles y permisos</h3>
            <div className="role-info">
              <b>Administrador</b>
              <p>Acceso total y gestión de usuarios.</p>
            </div>
            <div className="role-info">
              <b>Empleado — Cajas</b>
              <p>Ventas, clientes e historial.</p>
            </div>
            <div className="role-info">
              <b>Empleado — Inventario</b>
              <p>Productos, entradas, salidas y stock.</p>
            </div>
            <div className="role-info">
              <b>Cliente</b>
              <p>Catálogo, reservas y programa de puntos.</p>
            </div>
            <div className="notice">
              <b>Regla de seguridad</b>
              <br />
              El último administrador activo y el propio usuario no pueden ser desactivados.
            </div>
          </aside>
        </section>
      </div>

      {modal !== undefined && (
        <UserModal user={modal} close={() => setModal(undefined)} save={save} />
      )}
    </AppLayout>
  )
}

function UserModal({
  user,
  close,
  save,
}: {
  user: User | null
  close: () => void
  save: (data: Record<string, unknown>) => Promise<void>
}) {
  const [nombre, setNombre] = useState(user?.nombre ?? '')
  const [apellido, setApellido] = useState(user?.apellido ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  // Solo se usa al EDITAR: al crear, la contraseña es autogenerada por el servidor
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [role, setRole] = useState<RoleId>(user?.id_rol ?? 2)
  const [telefono, setTelefono] = useState(user?.telefono ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    const cleanNombre = nombre.trim()
    const cleanApellido = apellido.trim()
    const cleanEmail = email.trim()

    if (!cleanNombre || !cleanApellido) {
      setError('El nombre y apellido son obligatorios.')
      return
    }

    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Por favor ingresa un correo electrónico válido.')
      return
    }

    if (user && password && password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.')
      return
    }

    setBusy(true)
    try {
      const data: Record<string, unknown> = {
        nombre: cleanNombre,
        apellido: cleanApellido,
        email: cleanEmail,
        id_rol: role,
        telefono: telefono.trim(),
      }
      if (user && password) {
        data.password = password
      }
      await save(data)
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No fue posible guardar el usuario. Verifica los datos.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      as="form"
      onSubmit={submit}
      onClose={close}
      maxWidth={520}
      ariaLabel={user ? 'Editar usuario' : 'Crear usuario'}
    >
      <ModalHeader
        icon="manage_accounts"
        title={user ? 'Editar usuario' : 'Crear nuevo usuario'}
        subtitle={user ? 'Actualiza los datos del usuario.' : 'Registra el usuario y asigna su rol.'}
      />

      {error && <Alert>{error}</Alert>}

        <div className="form-grid">
          <label>
            Nombre
            <input
              value={nombre}
              onChange={(e) => {
                setNombre(e.target.value)
                if (error) setError('')
              }}
              required
              disabled={busy}
            />
          </label>
          <label>
            Apellido
            <input
              value={apellido}
              onChange={(e) => {
                setApellido(e.target.value)
                if (error) setError('')
              }}
              required
              disabled={busy}
            />
          </label>
          <label>
            Correo
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (error) setError('')
              }}
              required
              disabled={busy}
            />
          </label>
          {/* El campo de contraseña solo se muestra al EDITAR un usuario existente */}
          {user && (
            <label>
              Nueva contraseña (opcional)
              <div className="password-field-wrapper">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  minLength={8}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (error) setError('')
                  }}
                  disabled={busy}
                  placeholder="Sin cambios si queda vacía"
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
          )}
          <label>
            Teléfono
            <input
              value={telefono}
              onChange={(e) => {
                setTelefono(e.target.value)
                if (error) setError('')
              }}
              disabled={busy}
            />
          </label>
          <label>
            Rol
            <select
              value={role}
              onChange={(e) => setRole(Number(e.target.value) as RoleId)}
              disabled={busy}
            >
              {Object.entries(roles).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="button-row">
          <button type="button" className="btn" onClick={close} disabled={busy}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Guardando...' : 'Guardar usuario'}
          </button>
        </div>
    </Modal>
  )
}
