import { useState, type FormEvent } from 'react'
import { clientsApi, type Client } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { Alert, Modal, ModalHeader } from '../common/Modal'

type NuevoClienteModalProps = {
  isOpen: boolean
  onClose: () => void
  onClientCreated: (client: Client, message: string) => void
}

export function NuevoClienteModal({ isOpen, onClose, onClientCreated }: NuevoClienteModalProps) {
  const [clientType, setClientType] = useState<'casual' | 'frecuente'>('casual')
  const [nombre, setNombre] = useState('')
  const [apellido, setApellido] = useState('')
  const [email, setEmail] = useState('')
  const [tipoDocumento, setTipoDocumento] = useState('CI')
  const [numeroDocumento, setNumeroDocumento] = useState('')
  const [complemento, setComplemento] = useState('')
  const [telefono, setTelefono] = useState('')
  const [ciudad, setCiudad] = useState('La Paz')
  const [objetivo, setObjetivo] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  if (!isOpen) return null

  const reset = () => {
    setNombre('')
    setApellido('')
    setEmail('')
    setTipoDocumento('CI')
    setNumeroDocumento('')
    setComplemento('')
    setTelefono('')
    setCiudad('La Paz')
    setObjetivo('')
    setError('')
  }

  const handleClose = () => {
    reset()
    onClose()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!nombre.trim() || !apellido.trim()) {
      setError('El nombre y el apellido son obligatorios.')
      return
    }

    if (clientType === 'frecuente' && !email.trim()) {
      setError('El correo electrónico es obligatorio para el cliente frecuente (se le enviará la contraseña autogenerada).')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const payload: Record<string, unknown> = {
        nombre: nombre.trim(),
        apellido: apellido.trim(),
        ...(telefono.trim() ? { telefono: telefono.trim() } : {}),
        ...(numeroDocumento.trim()
          ? {
              tipo_documento: tipoDocumento,
              numero_documento: numeroDocumento.trim(),
              ...(complemento.trim() ? { complemento: complemento.trim() } : {}),
            }
          : {}),
      }

      if (clientType === 'frecuente') {
        payload.email = email.trim().toLowerCase()
        if (ciudad.trim()) payload.ciudad = ciudad.trim()
        if (objetivo) payload.objetivo = objetivo
      }

      const res = await clientsApi.create(payload)
      const created = res.data as Client

      const successMsg =
        clientType === 'frecuente'
          ? `Cliente frecuente ${created.nombre} ${created.apellido} registrado. Se generó y envió la contraseña a ${email.trim()}.`
          : `Cliente casual ${created.nombre} ${created.apellido} registrado para el recibo.`

      reset()
      onClientCreated(created, successMsg)
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, 'No se pudo registrar el cliente.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal onClose={handleClose} maxWidth={640} ariaLabel="Registrar nuevo cliente">
      <ModalHeader
        icon="person_add"
        title="Registrar Nuevo Cliente"
        subtitle="Registra al cliente directamente para asociarlo a la venta."
      />

      {error && <Alert>{error}</Alert>}

      <form onSubmit={handleSubmit}>
        <div className="client-type-selector">
          <button
            type="button"
            className={`client-type-btn ${clientType === 'casual' ? 'active' : ''}`}
            onClick={() => setClientType('casual')}
          >
            <span className="material-icons">receipt_long</span>
            <strong>Cliente Casual</strong>
            <small>Solo para el recibo (sin cuenta)</small>
          </button>

          <button
            type="button"
            className={`client-type-btn ${clientType === 'frecuente' ? 'active' : ''}`}
            onClick={() => setClientType('frecuente')}
          >
            <span className="material-icons">stars</span>
            <strong>Cliente Frecuente</strong>
            <small>Con cuenta y puntos de fidelidad</small>
          </button>
        </div>

        {clientType === 'casual' ? (
          <div className="client-info-alert">
            <span className="material-icons">info</span>
            <span>
              <strong>Modo Casual:</strong> No requiere correo ni contraseña. Guarda los datos mínimos para emitir el
              recibo o comprobante oficial.
            </span>
          </div>
        ) : (
          <div className="client-info-alert" style={{ background: '#fefce8', borderColor: '#fef08a', color: '#854d0e' }}>
            <span className="material-icons">mark_email_read</span>
            <span>
              <strong>Modo Frecuente:</strong> Se creará una cuenta de acceso. <strong>La contraseña se autogenerará y se
              enviará automáticamente a su correo electrónico.</strong>
            </span>
          </div>
        )}

        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <label className="sale-field">
            Nombre *
            <input
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Carlos"
              required
            />
          </label>

          <label className="sale-field">
            Apellido *
            <input
              type="text"
              value={apellido}
              onChange={(e) => setApellido(e.target.value)}
              placeholder="Ej. Mendoza"
              required
            />
          </label>
        </div>

        {clientType === 'frecuente' && (
          <label className="sale-field" style={{ marginTop: 14 }}>
            Correo Electrónico * (para envío de contraseña)
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cliente@ejemplo.com"
              required
            />
          </label>
        )}

        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '120px 1fr 90px', gap: 10, marginTop: 14 }}>
          <label className="sale-field">
            Tipo Doc.
            <select value={tipoDocumento} onChange={(e) => setTipoDocumento(e.target.value)}>
              <option value="CI">CI</option>
              <option value="NIT">NIT</option>
              <option value="PASAPORTE">Pasaporte</option>
              <option value="OTRO">Otro</option>
            </select>
          </label>

          <label className="sale-field">
            Número de Documento {clientType === 'casual' ? '(para recibo)' : ''}
            <input
              type="text"
              value={numeroDocumento}
              onChange={(e) => setNumeroDocumento(e.target.value)}
              placeholder="Ej. 6849201"
            />
          </label>

          <label className="sale-field">
            Compl.
            <input
              type="text"
              value={complemento}
              onChange={(e) => setComplemento(e.target.value)}
              placeholder="1A"
            />
          </label>
        </div>

        <div className="form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 14 }}>
          <label className="sale-field">
            Teléfono (opcional)
            <input
              type="tel"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="Ej. 76543210"
            />
          </label>

          {clientType === 'frecuente' ? (
            <label className="sale-field">
              Ciudad
              <input
                type="text"
                value={ciudad}
                onChange={(e) => setCiudad(e.target.value)}
                placeholder="La Paz, Santa Cruz..."
              />
            </label>
          ) : (
            <div />
          )}
        </div>

        {clientType === 'frecuente' && (
          <label className="sale-field" style={{ marginTop: 14 }}>
            Objetivo de Entrenamiento (opcional)
            <select value={objetivo} onChange={(e) => setObjetivo(e.target.value)}>
              <option value="">Sin especificar</option>
              <option value="hipertrofia">Hipertrofia</option>
              <option value="deficit_calorico">Déficit calórico</option>
              <option value="rendimiento_energia">Rendimiento y energía</option>
              <option value="recuperacion_muscular_articular">Recuperación muscular y articular</option>
            </select>
          </label>
        )}

        <div className="button-row" style={{ marginTop: 22, justifyContent: 'flex-end', display: 'flex', gap: 10 }}>
          <button type="button" className="btn" onClick={handleClose} disabled={submitting}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={submitting}>
            {submitting ? 'Registrando…' : clientType === 'frecuente' ? 'Crear Cuenta y Seleccionar' : 'Crear y Seleccionar'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
