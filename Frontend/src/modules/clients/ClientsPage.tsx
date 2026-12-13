import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  type Client,
  type NivelExperiencia,
  type ObjetivoFisico,
  type Somatotipo,
  clientsApi,
  resolveImageUrl,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { AppLayout } from '../layout/AppLayout'
import { Pagination } from '../common/Pagination'
import { QueuedImage } from '../common/QueuedImage'
import { Alert, Modal, ModalHeader } from '../common/Modal'
import { PhotoPicker } from '../common/PhotoPicker'

/** Registros por página por defecto (el selector permite 20, 50 o 100). */
const PAGE_SIZE = 20
/** Campos binarios 0/1 de las restricciones (mismos nombres que la API/PostgreSQL). */
type BinaryKey =
  | 'hipertension'
  | 'sensibilidad_cafeina'
  | 'afeccion_renal'
  | 'afeccion_hepatica'
  | 'diabetes'
  | 'restriccion_azucar'
  | 'intolerancia_lactosa'
  | 'celiaquia'
  | 'vegano'
  | 'vegetariano'

const CLINICAL_FIELDS: { key: BinaryKey; label: string }[] = [
  { key: 'hipertension', label: 'Hipertensión' },
  { key: 'sensibilidad_cafeina', label: 'Sensibilidad a la cafeína' },
  { key: 'afeccion_renal', label: 'Afección renal' },
  { key: 'afeccion_hepatica', label: 'Afección hepática' },
  { key: 'diabetes', label: 'Diabetes' },
  { key: 'restriccion_azucar', label: 'Restricción de azúcar' },
]

const DIET_FIELDS: { key: BinaryKey; label: string }[] = [
  { key: 'intolerancia_lactosa', label: 'Intolerancia a la lactosa' },
  { key: 'celiaquia', label: 'Condición celíaca' },
  { key: 'vegano', label: 'Vegano' },
  { key: 'vegetariano', label: 'Vegetariano' },
]

const ALL_FLAGS = [...CLINICAL_FIELDS, ...DIET_FIELDS]

const OBJETIVO_OPTIONS: { value: ObjetivoFisico | ''; label: string }[] = [
  { value: 'hipertrofia', label: 'Hipertrofia' },
  { value: 'deficit_calorico', label: 'Déficit calórico' },
  { value: 'rendimiento_energia', label: 'Rendimiento / Energía' },
  { value: 'recuperacion_muscular_articular', label: 'Recuperación muscular y articular' },
]

const SOMATOTIPO_OPTIONS: { value: Somatotipo | ''; label: string }[] = [
  { value: 'ectomorfo', label: 'Ectomorfo' },
  { value: 'mesomorfo', label: 'Mesomorfo' },
  { value: 'endomorfo', label: 'Endomorfo' },
]

const EXPERIENCIA_OPTIONS: { value: NivelExperiencia | ''; label: string }[] = [
  { value: 'principiante', label: 'Principiante' },
  { value: 'intermedio', label: 'Intermedio' },
  { value: 'avanzado', label: 'Avanzado' },
]

/** La edad no se almacena: se deriva de la fecha de nacimiento (evita duplicar datos). */
function calcularEdad(fechaNacimiento?: string): string {
  if (!fechaNacimiento) return 'No calculable'
  const born = new Date(fechaNacimiento)
  if (Number.isNaN(born.getTime())) return 'No calculable'
  const ref = new Date()
  let edad = ref.getFullYear() - born.getFullYear()
  const diffMes = ref.getMonth() - born.getMonth()
  if (diffMes < 0 || (diffMes === 0 && ref.getDate() < born.getDate())) edad--
  return edad >= 0 && edad < 120 ? `${edad} años` : 'No calculable'
}

export function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [modalClient, setModalClient] = useState<Client | null | undefined>(undefined)
  const [notice, setNotice] = useState('')
  const [noticeType, setNoticeType] = useState<'success' | 'error'>('success')
  const [loading, setLoading] = useState(true)

  const loadClients = async () => {
    setLoading(true)
    try {
      const res = await clientsApi.list(true)
      setClients(res.data)
    } catch (err: unknown) {
      setNotice(getFriendlyErrorMessage(err, 'No fue posible cargar el listado de clientes.'))
      setNoticeType('error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadClients()
  }, [])

  const filteredClients = useMemo(() => {
    return clients.filter((c) => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && c.estado) ||
        (statusFilter === 'inactive' && !c.estado)

      const text = `${c.nombre} ${c.apellido} ${c.email || ''} ${c.telefono || ''} ${c.numero_documento || ''}`.toLowerCase()
      const matchesQuery = text.includes(query.toLowerCase())

      return matchesStatus && matchesQuery
    })
  }, [clients, query, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filteredClients.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visibleClients = filteredClients.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const handleToggleStatus = async (c: Client) => {
    const action = c.estado ? 'desactivar' : 'activar'
    if (!confirm(`¿Estás seguro de que deseas ${action} a ${c.nombre} ${c.apellido}?`)) return

    try {
      await clientsApi.deactivate(c.id_cliente)
      setNotice(`Cliente ${c.nombre} ${c.apellido} ${c.estado ? 'desactivado' : 'activado'} correctamente.`)
      setNoticeType('success')
      await loadClients()
    } catch (err: unknown) {
      setNotice(getFriendlyErrorMessage(err, `No se pudo ${action} el cliente.`))
      setNoticeType('error')
    }
  }

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    setNotice(msg)
    setNoticeType(type)
  }

  const activeCount = clients.filter((c) => c.estado).length
  const totalPoints = clients.reduce((acc, c) => acc + (c.puntos_fidelidad || 0), 0)

  return (
    <AppLayout>
      <div className="page">
        <div className="section-title">
          <div>
            <h1>Gestión de Clientes</h1>
            <p>Registro, administración de membresías y puntos de fidelidad.</p>
          </div>
          <button className="btn primary" onClick={() => setModalClient(null)}>
            ＋ &nbsp; Nuevo Cliente
          </button>
        </div>

        {/* Resumen KPI */}
        <section className="metrics" style={{ marginTop: 18, marginBottom: 20, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <article className="metric">
            <span className="metric-label">TOTAL CLIENTES</span>
            <strong>{clients.length}</strong>
            <small style={{ color: '#ff6255' }}>Registrados en sistema</small>
          </article>
          <article className="metric">
            <span className="metric-label">CLIENTES ACTIVOS</span>
            <strong>{activeCount}</strong>
            <small style={{ color: '#28a882' }}>Con acceso habilitado</small>
          </article>
          <article className="metric">
            <span className="metric-label">PUNTOS DE FIDELIDAD</span>
            <strong>{totalPoints.toLocaleString()} pts</strong>
            <small style={{ color: '#d97706' }}>Acumulados en compras</small>
          </article>
        </section>

        {notice && (
          <div
            className={noticeType === 'success' ? 'login-success' : 'login-error'}
            style={{ marginBottom: 20 }}
            role="status"
          >
            <span className="success-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>
                {noticeType === 'success' ? 'check_circle' : 'warning'}
              </span>
            </span>
            <div className="success-content">{notice}</div>
          </div>
        )}

        {/* Barra de herramientas */}
        <div className="users-toolbar">
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(1) }}
            placeholder="⌕  Buscar por nombre, correo, teléfono o CI..."
          />
          <select
            className="filter"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value as 'all' | 'active' | 'inactive'); setPage(1) }}
          >
            <option value="all">Todos los estados</option>
            <option value="active">Solo Activos</option>
            <option value="inactive">Solo Inactivos</option>
          </select>
        </div>

        {/* Clientes en cartas */}
        {loading ? (
          <div style={{ marginTop: 16, padding: 40, textAlign: 'center', color: '#888' }}>Cargando clientes…</div>
        ) : filteredClients.length === 0 ? (
          <div style={{ marginTop: 16, padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>people</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron clientes</h3>
            <p style={{ color: '#777', fontSize: 14 }}>No hay clientes registrados con los filtros aplicados.</p>
          </div>
        ) : (
          <>
            <div className="cards-grid" style={{ marginTop: 16 }}>
              {visibleClients.map((c) => (
                <ClientCard
                  key={c.id_cliente}
                  client={c}
                  onEdit={() => setModalClient(c)}
                  onToggle={() => void handleToggleStatus(c)}
                />
              ))}
            </div>
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={filteredClients.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
              label="clientes"
            />
          </>
        )}
      </div>

      {/* Formulario único de cliente: datos + foto + salud/preferencias */}
      {modalClient !== undefined && (
        <ClientModal
          client={modalClient}
          close={() => setModalClient(undefined)}
          reload={loadClients}
          onDone={notify}
        />
      )}
    </AppLayout>
  )
}

/** Carta de cliente: foto de perfil cuadrada, datos clave y acciones. */
function ClientCard({
  client: c,
  onEdit,
  onToggle,
}: {
  client: Client
  onEdit: () => void
  onToggle: () => void
}) {
  const initials = `${c.nombre[0] || ''}${c.apellido[0] || ''}`.toUpperCase()
  return (
    <article className="entity-card">
      <QueuedImage
        src={resolveImageUrl(c.foto_perfil)}
        alt={`${c.nombre} ${c.apellido}`}
        className="entity-card__photo"
        placeholder={<span className="entity-card__photo-fallback">{initials}</span>}
      />
      <div className="entity-card__body">
        <strong title={`${c.nombre} ${c.apellido}`}>{c.nombre} {c.apellido}</strong>
        <small title={c.email || undefined}>{c.email || 'Sin correo asociado'}</small>
      </div>
      <dl className="entity-card__meta">
        <div>
          <dt>Teléfono</dt>
          <dd>{c.telefono || 'Sin teléfono'}</dd>
        </div>
        <div>
          <dt>Documento</dt>
          <dd>{c.numero_documento ? `${c.tipo_documento || 'CI'}: ${c.numero_documento}` : '—'}</dd>
        </div>
        <div>
          <dt>Puntos</dt>
          <dd className="entity-card__points">{c.puntos_fidelidad ?? 0} pts</dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd><span className={c.estado ? 'state-badge' : 'state-badge inactive'}>{c.estado ? 'Activo' : 'Inactivo'}</span></dd>
        </div>
      </dl>
      <footer className="entity-card__actions">
        <button className="btn outline" onClick={onEdit} title="Ver y editar cliente">
          <span className="material-icons" style={{ fontSize: 15 }}>edit</span> Editar
        </button>
        <button className="btn" onClick={onToggle} title={c.estado ? 'Desactivar cliente' : 'Activar cliente'}>
          <span className="material-icons" style={{ fontSize: 15 }}>{c.estado ? 'backspace' : 'restore'}</span>
          {c.estado ? 'Desactivar' : 'Activar'}
        </button>
      </footer>
    </article>
  )
}

/** Formulario único de cliente: se ve y edita todo (datos, contacto, foto, salud) aquí. */
function ClientModal({
  client,
  close,
  reload,
  onDone,
}: {
  client: Client | null
  close: () => void
  reload: () => Promise<void>
  onDone: (msg: string, type?: 'success' | 'error') => void
}) {
  const [nombre, setNombre] = useState(client?.nombre ?? '')
  const [apellido, setApellido] = useState(client?.apellido ?? '')
  const [email, setEmail] = useState(client?.email ?? '')
  const [fechaNacimiento, setFechaNacimiento] = useState(
    client?.fecha_nacimiento ? client.fecha_nacimiento.slice(0, 10) : '',
  )
  const [telefono, setTelefono] = useState(client?.telefono ?? '')
  const [telefonoSecundario, setTelefonoSecundario] = useState(client?.telefono_secundario ?? '')
  const [direccion, setDireccion] = useState(client?.direccion ?? '')
  const [ciudad, setCiudad] = useState(client?.ciudad ?? '')
  const [tipoDocumento, setTipoDocumento] = useState(client?.tipo_documento ?? 'CI')
  const [numeroDocumento, setNumeroDocumento] = useState(client?.numero_documento ?? '')
  const [complemento, setComplemento] = useState(client?.complemento ?? '')
  const [puntosFidelidad, setPuntosFidelidad] = useState(client?.puntos_fidelidad ?? 0)
  const [estado, setEstado] = useState(client?.estado ?? true)
  // Restricciones: booleanos en UI, 0/1 en el payload (estándar del backend).
  const [flags, setFlags] = useState<Record<BinaryKey, boolean>>(
    () => Object.fromEntries(ALL_FLAGS.map((f) => [f.key, Boolean(client?.[f.key])])) as Record<BinaryKey, boolean>,
  )
  const [objetivo, setObjetivo] = useState<ObjetivoFisico | ''>(client?.objetivo ?? '')
  const [imcInput, setImcInput] = useState(client?.imc != null ? String(client.imc) : '')
  const [somatotipo, setSomatotipo] = useState<Somatotipo | ''>(client?.somatotipo ?? '')
  const [experiencia, setExperiencia] = useState<NivelExperiencia | ''>(client?.nivel_experiencia ?? '')

  // Foto de perfil
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState<string | null>(resolveImageUrl(client?.foto_perfil))

  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview)
    }
  }, [photoPreview])

  const pickPhoto = (file: File | undefined) => {
    if (!file) return
    setPhotoFile(file)
    setPhotoPreview(URL.createObjectURL(file))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    const cleanNombre = nombre.trim()
    const cleanApellido = apellido.trim()
    const cleanEmail = email.trim()

    if (!cleanNombre || !cleanApellido) {
      setError('El nombre y apellido son campos requeridos.')
      return
    }
    if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setError('Por favor ingresa un correo electrónico válido.')
      return
    }

    let imc: number | null = null
    if (imcInput.trim() !== '') {
      imc = Number(imcInput)
      if (!Number.isFinite(imc) || imc <= 0 || imc > 100) {
        setError('El IMC debe ser un número mayor que 0 y hasta 100.')
        return
      }
    }

    const payload: Record<string, unknown> = {
      nombre: cleanNombre,
      apellido: cleanApellido,
      email: cleanEmail,
      fecha_nacimiento: fechaNacimiento || null,
      telefono: telefono.trim() || null,
      telefono_secundario: telefonoSecundario.trim() || null,
      direccion: direccion.trim() || null,
      ciudad: ciudad.trim() || null,
      tipo_documento: tipoDocumento || null,
      numero_documento: numeroDocumento.trim() || null,
      complemento: complemento.trim() || null,
      puntos_fidelidad: Number(puntosFidelidad) || 0,
      // Restricciones dietéticas/clínicas y variables del modelo CART
      ...Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v ? 1 : 0])),
      objetivo: objetivo || null,
      imc,
      somatotipo: somatotipo || null,
      nivel_experiencia: experiencia || null,
    }
    if (client) payload.estado = estado

    setBusy(true)
    let saved = false
    try {
      let clientId: number
      if (client) {
        await clientsApi.update(client.id_cliente, payload)
        clientId = client.id_cliente
      } else {
        const created = await clientsApi.create(payload)
        clientId = (created.data as { id_cliente: number }).id_cliente
      }
      saved = true

      if (photoFile) {
        await clientsApi.uploadPhoto(clientId, photoFile)
      }

      onDone(client ? 'Cliente actualizado correctamente.' : 'Cliente registrado con éxito.')
      await reload()
      close()
    } catch (err) {
      if (saved) {
        // El cliente ya quedó guardado: evitamos que reintente y duplique el registro.
        onDone(`Los datos se guardaron, pero no se pudo subir la foto: ${getFriendlyErrorMessage(err, 'error desconocido')}`, 'error')
        await reload()
        close()
      } else {
        setError(getFriendlyErrorMessage(err, 'No fue posible guardar los datos del cliente.'))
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
      ariaLabel={client ? 'Ficha del cliente' : 'Registrar nuevo cliente'}
    >
      <ModalHeader
        icon="person_add"
        title={client ? 'Ficha del Cliente' : 'Registrar Nuevo Cliente'}
        subtitle={client ? 'Actualiza los datos del cliente.' : 'Registra los datos del cliente.'}
      />

      {error && <Alert>{error}</Alert>}

      <PhotoPicker
        preview={photoPreview}
        initials={`${nombre[0] || ''}${apellido[0] || ''}`.toUpperCase()}
        label="Foto de perfil"
        hint="Formatos: JPG, PNG o WebP."
        busy={busy}
        onSelect={pickPhoto}
        extra={client ? (
          <p style={{ margin: '6px 0 0', color: '#ff6255', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
            <span className="material-icons" style={{ fontSize: 14 }}>stars</span> {puntosFidelidad} pts de fidelidad
          </p>
        ) : undefined}
      />

        {/* Datos personales y contacto */}
        {!client && (
          <div className="info-badge" style={{ margin: '0 0 14px', background: '#eff6ff', color: '#1e40af', padding: '10px 14px', borderRadius: 6, fontSize: 12, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <span className="material-icons" style={{ fontSize: 16, flexShrink: 0 }}>info</span>
            <span>
              Enviaremos una contraseña temporal; deberá cambiarla al ingresar.
            </span>
          </div>
        )}

        <div className="form-grid">
          <label>
            NOMBRE *
            <input value={nombre} onChange={(e) => { setNombre(e.target.value); if (error) setError('') }} required disabled={busy} placeholder="Ej. Carlos" />
          </label>
          <label>
            APELLIDO *
            <input value={apellido} onChange={(e) => { setApellido(e.target.value); if (error) setError('') }} required disabled={busy} placeholder="Ej. Mamani" />
          </label>
          <label>
            CORREO ELECTRÓNICO *
            <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); if (error) setError('') }} required disabled={busy} placeholder="cliente@ejemplo.com" />
          </label>
          <label>
            FECHA DE NACIMIENTO
            <input type="date" value={fechaNacimiento} onChange={(e) => setFechaNacimiento(e.target.value)} disabled={busy} />
          </label>
          <label>
            TELÉFONO
            <input value={telefono} onChange={(e) => setTelefono(e.target.value)} disabled={busy} placeholder="Ej. 76543210" />
          </label>
          <label>
            TELÉFONO SECUNDARIO
            <input value={telefonoSecundario} onChange={(e) => setTelefonoSecundario(e.target.value)} disabled={busy} placeholder="Ej. 2223344" />
          </label>
          <label>
            TIPO DOCUMENTO
            <select value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)} disabled={busy}>
              <option value="CI">Cédula de Identidad (CI)</option>
              <option value="NIT">NIT</option>
              <option value="PASAPORTE">Pasaporte</option>
            </select>
          </label>
          <label>
            NÚMERO DE DOCUMENTO
            <input value={numeroDocumento} onChange={(e) => setNumeroDocumento(e.target.value)} disabled={busy} placeholder="Ej. 8472910 LP" />
          </label>
          <label>
            COMPLEMENTO
            <input value={complemento} onChange={(e) => setComplemento(e.target.value)} disabled={busy} placeholder="Opcional" />
          </label>
          <label>
            DIRECCIÓN
            <input value={direccion} onChange={(e) => setDireccion(e.target.value)} disabled={busy} placeholder="Av. 6 de Agosto #1234" />
          </label>
          <label>
            CIUDAD
            <input value={ciudad} onChange={(e) => setCiudad(e.target.value)} disabled={busy} placeholder="La Paz, Cochabamba..." />
          </label>
          <label>
            EDAD (calculada)
            <input value={calcularEdad(fechaNacimiento)} disabled readOnly style={{ background: '#f8f6f0' }} />
          </label>
          <label>
            PUNTOS DE FIDELIDAD
            <input type="number" min={0} max={1000} value={puntosFidelidad} onChange={(e) => setPuntosFidelidad(Number(e.target.value))} disabled={busy} />
          </label>
          {client && (
            <label>
              ESTADO DEL CLIENTE
              <select value={estado ? 'active' : 'inactive'} onChange={(e) => setEstado(e.target.value === 'active')} disabled={busy}>
                <option value="active">Activo (Habilitado)</option>
                <option value="inactive">Inactivo (Desactivado)</option>
              </select>
            </label>
          )}
        </div>

        {/* Salud y preferencias */}
        <div style={{ marginTop: 18, padding: '12px 14px', background: '#fdfcf9', border: '1px solid #f0eee8', borderRadius: 8 }}>
          <b style={{ fontSize: 12, color: '#171614', display: 'block', marginBottom: 6 }}>
            Restricciones y preferencias para recomendaciones
          </b>
          <p style={{ fontSize: 12, color: '#77716c', margin: '0 0 10px', display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <span className="material-icons" style={{ fontSize: 16, flexShrink: 0 }}>info</span>
            <span>Estas preferencias se aplican a sus recomendaciones.</span>
          </p>

          <b style={{ fontSize: 11, color: '#888', display: 'block', letterSpacing: 0.5, marginBottom: 6 }}>RESTRICCIONES CLÍNICAS</b>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', marginBottom: 12 }}>
            {CLINICAL_FIELDS.map((f) => (
              <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={flags[f.key]} disabled={busy} onChange={(e) => setFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))} />
                {f.label}
              </label>
            ))}
          </div>

          <b style={{ fontSize: 11, color: '#888', display: 'block', letterSpacing: 0.5, marginBottom: 6 }}>RESTRICCIONES DIETÉTICAS</b>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', marginBottom: 12 }}>
            {DIET_FIELDS.map((f) => (
              <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={flags[f.key]} disabled={busy} onChange={(e) => setFlags((prev) => ({ ...prev, [f.key]: e.target.checked }))} />
                {f.label}
              </label>
            ))}
          </div>

          <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <label>
              OBJETIVO PRINCIPAL
              <select value={objetivo} onChange={(e) => setObjetivo(e.target.value as ObjetivoFisico | '')} disabled={busy}>
                <option value="">Sin definir</option>
                {OBJETIVO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <label>
              IMC
              <input type="number" step="0.1" min={0.1} max={100} value={imcInput} onChange={(e) => setImcInput(e.target.value)} disabled={busy} placeholder="Ej. 24.5" />
            </label>
            <label>
              SOMATOTIPO
              <select value={somatotipo} onChange={(e) => setSomatotipo(e.target.value as Somatotipo | '')} disabled={busy}>
                <option value="">Sin definir</option>
                {SOMATOTIPO_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <label>
              NIVEL DE EXPERIENCIA
              <select value={experiencia} onChange={(e) => setExperiencia(e.target.value as NivelExperiencia | '')} disabled={busy}>
                <option value="">Sin definir</option>
                {EXPERIENCIA_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="button-row" style={{ marginTop: 22 }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancelar</button>
          <button type="submit" className="btn primary" disabled={busy} style={{ minWidth: 160 }}>
            {busy ? 'Guardando...' : client ? 'Guardar cambios' : 'Registrar cliente'}
          </button>
        </div>
    </Modal>
  )
}
