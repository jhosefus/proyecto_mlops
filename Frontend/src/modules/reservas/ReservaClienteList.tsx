import { useCallback, useEffect, useState } from 'react'
import { reservasApi, type Reserva } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { ESTADO_COLOR, ESTADO_LABEL } from './estados'

function formatoFecha(value?: string | null): string {
  if (!value) return '—'
  return new Date(value).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * Lista de reservas del cliente (modelo carrito: un código con varios productos).
 * Se reutiliza tanto en la página dedicada como en la pestaña del portal.
 */
export function ReservaClienteList() {
  const [reservas, setReservas] = useState<Reserva[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const cargar = useCallback(() => {
    setLoading(true)
    setError('')
    reservasApi
      .myReservas()
      .then((res) => setReservas(res.data))
      .catch((err: unknown) => setError(getFriendlyErrorMessage(err, 'No fue posible cargar tus reservas.')))
      .finally(() => setLoading(false))
  }, [])

  useEffect(cargar, [cargar])

  if (loading) {
    return <div className="card" style={{ padding: 28, textAlign: 'center', marginTop: 24 }}>Cargando tus reservas…</div>
  }

  if (error) {
    return (
      <div className="login-error" role="alert" style={{ marginTop: 20 }}>
        <span className="error-icon" aria-hidden="true">
          <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
        </span>
        <div className="error-content">{error}</div>
        <div style={{ marginTop: 12 }}>
          <button className="btn" onClick={cargar}>Reintentar</button>
        </div>
      </div>
    )
  }

  const pendientes = reservas.filter((r) => r.estado === 'pendiente')
  const confirmadas = reservas.filter((r) => r.estado === 'aprobada')
  const historial = reservas.filter((r) => r.estado === 'retirada' || r.estado === 'cancelada' || r.estado === 'vencida')

  return (
    <>
      {pendientes.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <h2 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="material-icons" style={{ color: '#f59e0b' }}>schedule</span>
            Pendientes de aprobación ({pendientes.length})
          </h2>
          <p style={{ color: '#777', fontSize: 13, marginBottom: 16 }}>
            Un empleado debe revisar y aprobar tu solicitud. Después tendrás <b>3 días</b> para retirar los productos.
          </p>
          <div style={{ display: 'grid', gap: 16 }}>
            {pendientes.map((r) => <ReservaClienteCard key={r.id_reserva} reserva={r} />)}
          </div>
        </section>
      )}

      {confirmadas.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="material-icons" style={{ color: '#22c55e' }}>check_circle</span>
            Aprobadas y listas para retirar ({confirmadas.length})
          </h2>
          <div style={{ display: 'grid', gap: 16 }}>
            {confirmadas.map((r) => <ReservaClienteCard key={r.id_reserva} reserva={r} />)}
          </div>
        </section>
      )}

      {historial.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <h2 style={{ marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="material-icons" style={{ color: '#9ca3af' }}>history</span>
            Historial ({historial.length})
          </h2>
          <div style={{ display: 'grid', gap: 12 }}>
            {historial.map((r) => <ReservaClienteCard key={r.id_reserva} reserva={r} compact />)}
          </div>
        </section>
      )}

      {reservas.length === 0 && (
        <div className="card" style={{ marginTop: 24, padding: 40, textAlign: 'center' }}>
          <span className="material-icons" style={{ fontSize: 48, color: '#ccc' }}>bookmark_outline</span>
          <h3 style={{ margin: '16px 0 8px' }}>No tienes reservas</h3>
          <p style={{ color: '#777' }}>
            Agrega productos al carrito desde el catálogo o las recomendaciones y confirma tu reserva.
          </p>
        </div>
      )}

      <button className="btn" style={{ marginTop: 24 }} onClick={cargar}>
        <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle' }}>refresh</span>
        &nbsp;Actualizar
      </button>
    </>
  )
}

export function ReservaClienteCard({ reserva, compact }: { reserva: Reserva; compact?: boolean }) {
  const { bg, text, dot } = ESTADO_COLOR[reserva.estado]
  const fecha = formatoFecha(reserva.fecha_solicitud)
  const items = reserva.items ?? []
  const resumen = items.map((i) => `${i.cantidad}× ${i.producto_nombre || `Producto #${i.id_producto}`}`).join(', ')

  if (compact) {
    return (
      <article className="card" style={{ padding: 16, borderLeft: `4px solid ${dot}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div>
            <strong>{resumen || 'Reserva'}</strong>
            <small style={{ display: 'block', color: '#777', marginTop: 2 }}>
              {reserva.codigo_reserva} &nbsp;·&nbsp; {fecha}
            </small>
          </div>
          <span className="reserva-badge" style={{ background: bg, color: text }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot }} />
            {ESTADO_LABEL[reserva.estado]}
          </span>
        </div>
      </article>
    )
  }

  return (
    <article className="card" style={{ padding: 0, overflow: 'hidden', borderLeft: `4px solid ${dot}` }}>
      <div style={{ padding: '18px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <span className="reserva-badge" style={{ background: bg, color: text }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot }} />
            {ESTADO_LABEL[reserva.estado]}
          </span>
          <span className="reserva-code">{reserva.codigo_reserva}</span>
        </div>

        <ul style={{ margin: '0 0 12px', paddingLeft: 18, fontSize: 14, lineHeight: 1.7 }}>
          {items.map((i) => (
            <li key={i.id_producto}>
              <strong>{i.cantidad}×</strong> {i.producto_nombre || `Producto #${i.id_producto}`}
              {i.precio_unitario ? <small style={{ color: '#777' }}> — Bs. {Number(i.precio_unitario).toFixed(2)} c/u</small> : null}
            </li>
          ))}
        </ul>

        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13, color: '#666' }}>
          <span><span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle' }}>calendar_today</span> {fecha}</span>
          <span><span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle' }}>inventory_2</span> {reserva.total_unidades ?? items.reduce((s, i) => s + i.cantidad, 0)} unidades</span>
          {reserva.fecha_expiracion && (
            <span style={{ color: '#f59e0b' }}>
              <span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle' }}>timer</span>
              Vence: {formatoFecha(reserva.fecha_expiracion)}
            </span>
          )}
        </div>
      </div>

      {reserva.estado === 'pendiente' && (
        <div style={{ padding: '12px 20px', background: '#fffbeb', borderTop: '1px solid #fde68a' }}>
          <p style={{ margin: 0, fontSize: 13, color: '#92400e' }}>
            <span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle' }}>info</span>
            &nbsp;Tu solicitud está pendiente de aprobación por un empleado.
          </p>
        </div>
      )}

      {reserva.estado === 'aprobada' && (
        <div style={{ padding: '12px 20px', background: '#f0fdf4', borderTop: '1px solid #bbf7d0' }}>
          <p style={{ margin: 0, fontSize: 13, color: '#15803d', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="material-icons" style={{ fontSize: 16 }}>check_circle</span>
            <strong>¡Aprobada!</strong> Retira tus productos dentro de los próximos 3 días.
          </p>
        </div>
      )}
    </article>
  )
}
