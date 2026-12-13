import { useEffect, useMemo, useState, type FormEvent, type ChangeEvent } from 'react'
import { BASE_API_URL, resolveImageUrl } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { useAuth } from '../auth/AuthContext'
import { AppLayout } from '../layout/AppLayout'
import { Pagination } from '../common/Pagination'
import { QueuedImage } from '../common/QueuedImage'
import { Alert, Modal, ModalHeader } from '../common/Modal'
import { PhotoPicker } from '../common/PhotoPicker'

/** Registros por página por defecto (el selector permite 20, 50 o 100). */
const PAGE_SIZE = 20

type Employee = {
  id_empleado: number
  id_usuario: number
  id_rol?: number
  nombre: string
  apellido: string
  cargo: string
  salario: number
  email: string
  documento?: {
    id_documento: number
    tipo_documento: string
    numero_documento: string
    complemento: string | null
  } | null
  foto_perfil?: string | null
}

const docTypes = ['CI', 'NIT', 'PASAPORTE']

const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem('bolfitness_token')}` })

export function EmployeesPage() {
  const { user: _actor } = useAuth()
  const [employees, setEmployees] = useState<Employee[]>([])
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [modal, setModal] = useState<Employee | null | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [noticeType, setNoticeType] = useState<'success' | 'error'>('success')
  const [loading, setLoading] = useState(true)

  const load = async () => {
    setLoading(true)
    try {
      const res = await fetch(`${BASE_API_URL}/system/employees`, { headers: authHeader() })
      if (!res.ok) throw new Error('Error al cargar empleados')
      setEmployees(await res.json())
    } catch (e) {
      setNotice(getFriendlyErrorMessage(e, 'No se pudo cargar la lista de empleados.'))
      setNoticeType('error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const visible = useMemo(
    () =>
      employees.filter(
        (e) =>
          (role === 'all' || e.cargo.toLowerCase().includes(role.toLowerCase())) &&
          `${e.nombre} ${e.apellido} ${e.email}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [employees, query, role],
  )

  const totalPages = Math.max(1, Math.ceil(visible.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visibleEmployees = visible.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setNotice(msg)
    setNoticeType(type)
  }

  return (
    <AppLayout>
      <div className="page">
        <div className="section-title">
          <div>
            <h1>Gestión de Empleados</h1>
            <p>Administra personal, cargos, documentos y foto de perfil.</p>
          </div>
          <button className="btn primary" onClick={() => setModal(null)}>
            ＋ &nbsp; Nuevo empleado
          </button>
        </div>

        <div className="users-toolbar">
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(1) }}
            placeholder="⌕  Buscar por nombre, correo o cargo..."
          />
          <select className="filter" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}>
            <option value="all">Todos los cargos</option>
            <option value="administrador">Administrador</option>
            <option value="cajas">Cajas</option>
            <option value="inventario">Inventario</option>
            <option value="staff">Staff</option>
          </select>
        </div>

        {notice && (
          <div className={noticeType === 'success' ? 'login-success' : 'login-error'} style={{ marginTop: 16 }} role="status">
            <span className="success-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>
                {noticeType === 'success' ? 'check_circle' : 'warning'}
              </span>
            </span>
            <div className="success-content">{notice}</div>
          </div>
        )}

        {/* Cargos y permisos: arriba, justo debajo del filtro */}
        <section className="card side-card" style={{ marginTop: 16 }}>
          <h3>Cargos y permisos</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0 24px' }}>
            <div className="role-info"><b>Administrador</b><p>Acceso total al sistema.</p></div>
            <div className="role-info"><b>Cajas</b><p>Ventas, clientes, reservas.</p></div>
            <div className="role-info"><b>Inventario</b><p>Productos, lotes, stock.</p></div>
            <div className="role-info"><b>Staff</b><p>Rol genérico para otros casos.</p></div>
          </div>
        </section>

        {/* Empleados en cartas */}
        {loading ? (
          <div style={{ marginTop: 16, padding: 40, textAlign: 'center', color: '#888' }}>Cargando empleados…</div>
        ) : visible.length === 0 ? (
          <div style={{ marginTop: 16, padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>badge</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron empleados</h3>
            <p style={{ color: '#777', fontSize: 14 }}>No hay empleados que coincidan con los filtros aplicados.</p>
          </div>
        ) : (
          <>
            <div className="cards-grid" style={{ marginTop: 16 }}>
              {visibleEmployees.map((e) => (
                <EmployeeCard key={e.id_empleado} employee={e} onEdit={() => setModal(e)} />
              ))}
            </div>
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={visible.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
              label="empleados"
            />
          </>
        )}
      </div>

      {modal !== undefined && (
        <EmployeeModal
          employee={modal}
          close={() => setModal(undefined)}
          onSuccess={(msg) => notify(msg)}
          onError={(msg) => notify(msg, 'error')}
          onSaved={load}
        />
      )}
    </AppLayout>
  )
}

/** Carta de empleado: foto de perfil cuadrada, datos clave y acción de edición. */
function EmployeeCard({ employee: e, onEdit }: { employee: Employee; onEdit: () => void }) {
  const initials = `${e.nombre[0] || ''}${e.apellido[0] || ''}`.toUpperCase()
  return (
    <article className="entity-card">
      <QueuedImage
        src={resolveImageUrl(e.foto_perfil)}
        alt={`${e.nombre} ${e.apellido}`}
        className="entity-card__photo"
        placeholder={<span className="entity-card__photo-fallback">{initials}</span>}
      />
      <div className="entity-card__body">
        <strong title={`${e.nombre} ${e.apellido}`}>{e.nombre} {e.apellido}</strong>
        <small title={e.email}>{e.email}</small>
      </div>
      <dl className="entity-card__meta">
        <div>
          <dt>Cargo</dt>
          <dd><span className={`role-badge role-${e.cargo.toLowerCase()}`}>{e.cargo}</span></dd>
        </div>
        <div>
          <dt>Salario</dt>
          <dd>Bs. {e.salario.toLocaleString('es-BO', { minimumFractionDigits: 2 })}</dd>
        </div>
        <div>
          <dt>Documento</dt>
          <dd>{e.documento ? `${e.documento.tipo_documento}: ${e.documento.numero_documento}` : 'Sin documento'}</dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd><span className="state-badge">Activo</span></dd>
        </div>
      </dl>
      <footer className="entity-card__actions">
        <button className="btn outline" onClick={onEdit} title="Ver y editar empleado">
          <span className="material-icons" style={{ fontSize: 15 }}>edit</span> Editar
        </button>
      </footer>
    </article>
  )
}

/** Formulario único de empleado: datos + foto de perfil + documento de identidad. */
function EmployeeModal({
  employee,
  close,
  onSuccess,
  onError,
  onSaved,
}: {
  employee: Employee | null
  close: () => void
  onSuccess: (msg: string) => void
  onError: (msg: string) => void
  onSaved: () => Promise<void> | void
}) {
  const [nombre, setNombre] = useState(employee?.nombre ?? '')
  const [apellido, setApellido] = useState(employee?.apellido ?? '')
  const [email, setEmail] = useState(employee?.email ?? '')
  const [role, setRole] = useState<number>(employee?.id_rol ?? 2)
  const [cargo, setCargo] = useState(employee?.cargo ?? 'staff')
  const [salario, setSalario] = useState(employee?.salario ?? 0)
  const [telefono, setTelefono] = useState('')

  // Foto de perfil
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(resolveImageUrl(employee?.foto_perfil))

  // Documento de identidad
  const [docFile, setDocFile] = useState<File | null>(null)
  const [docType, setDocType] = useState(employee?.documento?.tipo_documento ?? 'CI')
  const [docNumber, setDocNumber] = useState(employee?.documento?.numero_documento ?? '')
  const [docComplement, setDocComplement] = useState(employee?.documento?.complemento ?? '')

  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  const cargoFromRole = (r: number) => r === 1 ? 'Administrador' : r === 2 ? 'Cajas' : r === 3 ? 'Inventario' : 'staff'

  const pickPhoto = (file: File | undefined) => {
    if (!file) return
    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
  }

  const uploadPhoto = async (employeeId: number) => {
    if (!photoFile) return
    const formData = new FormData()
    formData.append('file', photoFile)
    const res = await fetch(`${BASE_API_URL}/system/employees/${employeeId}/profile-photo`, {
      method: 'POST',
      headers: authHeader(),
      body: formData,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || 'No se pudo subir la foto de perfil')
    }
  }

  const uploadDocument = async (employeeId: number) => {
    if (!docFile) return
    const formData = new FormData()
    formData.append('tipo_documento', docType)
    formData.append('numero_documento', docNumber)
    formData.append('complemento', docComplement)
    formData.append('file', docFile)
    const res = await fetch(`${BASE_API_URL}/system/employees/${employeeId}/document`, {
      method: 'POST',
      headers: authHeader(),
      body: formData,
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(err.detail || 'No se pudo subir el documento')
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    const cleanNombre = nombre.trim()
    const cleanApellido = apellido.trim()
    const cleanEmail = email.trim()
    const cleanTelefono = telefono.trim()
    const cleanCargo = cargo.trim() || cargoFromRole(role)

    if (!cleanNombre || !cleanApellido) {
      setError('El nombre y apellido son obligatorios.')
      return
    }
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Por favor ingresa un correo electrónico válido.')
      return
    }
    if (docFile && !docNumber.trim()) {
      setError('Ingresa el número del documento que vas a subir.')
      return
    }

    setBusy(true)
    let saved = false
    try {
      let employeeId: number
      if (employee) {
        // Editar usuario existente
        const data: Record<string, unknown> = {
          nombre: cleanNombre,
          apellido: cleanApellido,
          email: cleanEmail,
          id_rol: role,
          cargo: cleanCargo,
          salario,
          tipo_documento: docType,
          numero_documento: docNumber.trim(),
          complemento: docComplement.trim() || null,
        }
        if (cleanTelefono) data.telefono = cleanTelefono

        const res = await fetch(`${BASE_API_URL}/system/users/${employee.id_usuario}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...authHeader() },
          body: JSON.stringify(data),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.detail || 'Error al actualizar empleado')
        }
        employeeId = employee.id_empleado
        saved = true
      } else {
        // Crear usuario (crea también la fila de empleado)
        const data: Record<string, unknown> = {
          nombre: cleanNombre,
          apellido: cleanApellido,
          email: cleanEmail,
          id_rol: role,
          cargo: cleanCargo,
          salario,
          telefono: cleanTelefono,
          tipo_documento: docType,
          numero_documento: docNumber.trim(),
          complemento: docComplement.trim() || null,
        }
        const res = await fetch(`${BASE_API_URL}/system/users`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeader() },
          body: JSON.stringify(data),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.detail || 'Error al crear empleado')
        }
        const created = await res.json()
        const newUserId = created.id_usuario as number

        // Para adjuntar foto/documento necesitamos el id_empleado recién creado
        const listRes = await fetch(`${BASE_API_URL}/system/employees`, { headers: authHeader() })
        const list: Employee[] = listRes.ok ? await listRes.json() : []
        const createdEmployee = list.find((x) => x.id_usuario === newUserId)
        if (!createdEmployee) throw new Error('Empleado creado, pero no se pudo localizar para adjuntar archivos')
        employeeId = createdEmployee.id_empleado
        saved = true
      }

      await uploadDocument(employeeId)
      await uploadPhoto(employeeId)

      onSuccess(employee ? 'Empleado actualizado correctamente.' : 'Empleado registrado correctamente.')
      await onSaved()
      close()
    } catch (err) {
      if (saved) {
        // El empleado ya quedó guardado: no dejamos al usuario reintentar (crearía un duplicado).
        onError(`Los datos se guardaron, pero no se pudieron adjuntar los archivos: ${getFriendlyErrorMessage(err, 'error desconocido')}`)
        await onSaved()
        close()
      } else {
        onError(getFriendlyErrorMessage(err, 'No fue posible guardar el empleado.'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      as="form"
      onSubmit={submit}
      onClose={close}
      maxWidth={720}
      ariaLabel={employee ? 'Editar empleado' : 'Nuevo empleado'}
    >
      <ModalHeader
        icon="badge"
        title={employee ? 'Editar empleado' : 'Nuevo empleado'}
        subtitle={employee ? 'Actualiza los datos del empleado.' : 'Registra los datos del empleado.'}
      />

      {error && <Alert>{error}</Alert>}

      <PhotoPicker
        preview={photoPreview}
        initials={`${nombre[0] || ''}${apellido[0] || ''}`.toUpperCase()}
        label="Foto de perfil"
        hint="Formatos: JPG, PNG o WebP."
        busy={busy}
        onSelect={pickPhoto}
      />

        {/* Datos del empleado */}
        {!employee && (
          <div className="info-badge" style={{ margin: '0 0 14px', background: '#eff6ff', color: '#1e40af', padding: '10px 14px', borderRadius: 6, fontSize: 12, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <span className="material-icons" style={{ fontSize: 16, flexShrink: 0 }}>info</span>
            <span>
              Enviaremos una contraseña temporal; deberá cambiarla al ingresar.
            </span>
          </div>
        )}

        <div className="form-grid">
          <label>
            Nombre
            <input value={nombre} onChange={(e) => { setNombre(e.target.value); if (error) setError('') }} required disabled={busy} />
          </label>
          <label>
            Apellido
            <input value={apellido} onChange={(e) => { setApellido(e.target.value); if (error) setError('') }} required disabled={busy} />
          </label>
          <label>
            Correo
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); if (error) setError('') }} required disabled={busy} />
          </label>
          <label>
            Teléfono
            <input value={telefono} onChange={(e) => setTelefono(e.target.value)} disabled={busy} />
          </label>
          <label>
            Rol / Cargo
            <select value={role} onChange={(e) => { setRole(Number(e.target.value)); setCargo(cargoFromRole(Number(e.target.value))) }} disabled={busy}>
              <option value={1}>Administrador</option>
              <option value={2}>Cajas</option>
              <option value={3}>Inventario</option>
            </select>
          </label>
          <label>
            Cargo (personalizado)
            <input value={cargo} onChange={(e) => setCargo(e.target.value)} disabled={busy} />
          </label>
          <label>
            Salario (Bs.)
            <input type="number" step="0.01" min={0} value={salario} onChange={(e) => setSalario(Number(e.target.value))} required disabled={busy} />
          </label>
        </div>

        {/* Documento de identidad */}
        <div style={{ marginTop: 18, padding: 16, background: '#f8f6f0', borderRadius: 8, border: '1px solid #e5dfd7' }}>
          <b style={{ fontSize: 14, display: 'block', marginBottom: 4 }}>Documento de identidad</b>
          {employee?.documento && (
            <p style={{ margin: '0 0 12px', fontSize: 12, color: '#22c55e' }}>
              Actual: {employee.documento.tipo_documento}: {employee.documento.numero_documento}
              {employee.documento.complemento ? ` ${employee.documento.complemento}` : ''}
            </p>
          )}
          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <label>
              Tipo de documento
              <select value={docType} onChange={(e) => setDocType(e.target.value)} disabled={busy}>
                {docTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
            <label>
              Número de documento
              <input value={docNumber} onChange={(e) => setDocNumber(e.target.value)} placeholder="Ej. 8472910 LP" disabled={busy} />
            </label>
            <label>
              Complemento
              <input value={docComplement} onChange={(e) => setDocComplement(e.target.value)} placeholder="Opcional" disabled={busy} />
            </label>
            <label style={{ gridColumn: '1 / -1' }}>
              Foto / escaneo (imagen o PDF)
              <input type="file" accept="image/*,.pdf" onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files?.[0]) setDocFile(e.target.files[0]) }} disabled={busy} />
              {docFile && <small style={{ color: '#22c55e' }}><span className="material-icons" style={{ fontSize: 13, verticalAlign: '-2px' }}>check_circle</span> {docFile.name} ({Math.round(docFile.size / 1024)} KB)</small>}
            </label>
          </div>
        </div>

        <div className="button-row" style={{ marginTop: 20 }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancelar</button>
          <button className="btn primary" disabled={busy} style={{ minWidth: 160 }}>
            {busy ? 'Guardando...' : employee ? 'Guardar cambios' : 'Crear empleado'}
          </button>
        </div>
    </Modal>
  )
}
