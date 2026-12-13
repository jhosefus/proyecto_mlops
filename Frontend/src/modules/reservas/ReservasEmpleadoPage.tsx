import { useCallback, useEffect, useState } from 'react'
import { reservasApi, type Reserva, type ReservaRetiroPayload } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { ESTADO_COLOR, ESTADO_LABEL } from './estados'
import { AppLayout } from '../layout/AppLayout'
import { QuantityStepper } from '../common/QuantityStepper'

const METODOS_PAGO = [
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'qr', label: 'QR' },
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'transferencia', label: 'Transferencia' },
]

function bs(valor: number): string {
  return `Bs. ${valor.toFixed(2)}`
}

function resumenProductos(reserva: Reserva): string {
  const items = reserva.items ?? []
  if (items.length === 0) return '—'
  const texto = items.map((i) => `${i.cantidad}× ${i.producto_nombre || `#${i.id_producto}`}`).join(', ')
  return texto.length > 60 ? `${texto.slice(0, 60)}…` : texto
}

function fecha(value?: string | null): string {
  return value ? new Date(value).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}

export function ReservasEmpleadoPage() {
  const [reservas, setReservas] = useState<Reserva[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'all' | 'pendiente' | 'aprobada'>('pendiente')
  const [search, setSearch] = useState('')
  const [modalReserva, setModalReserva] = useState<Reserva | null>(null)
  const [retiroReserva, setRetiroReserva] = useState<Reserva | null>(null)
  const [detalleReserva, setDetalleReserva] = useState<Reserva | null>(null)
  const [success, setSuccess] = useState('')

  const cargar = useCallback(() => {
    setLoading(true)
    setError('')
    reservasApi
      .pending()
      .then((res) => setReservas(res.data))
      .catch((err: unknown) => setError(getFriendlyErrorMessage(err, 'No fue posible cargar las reservas.')))
      .finally(() => setLoading(false))
  }, [])

  useEffect(cargar, [cargar])

  const filtered = reservas.filter((r) => {
    const matchesFilter = filter === 'all' || r.estado === filter
    const text = `${r.cliente || ''} ${r.codigo_reserva || ''} ${resumenProductos(r)}`.toLowerCase()
    return matchesFilter && text.includes(search.toLowerCase())
  })

  const pendientesCount = reservas.filter((r) => r.estado === 'pendiente').length
  const confirmadasCount = reservas.filter((r) => r.estado === 'aprobada').length

  const handleConfirmar = async (reserva: Reserva) => {
    try {
      setError('')
      setSuccess('')
      await reservasApi.confirm({ codigo_reserva: reserva.codigo_reserva })
      setModalReserva(null)
      await cargar()
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, 'No se pudo aprobar la reserva.'))
    }
  }

  /** El modal de retiro maneja su propio error; aquí solo propagamos el fallo. */
  const handleRegistrarRetiro = async (payload: ReservaRetiroPayload) => {
    setError('')
    setSuccess('')
    const res = await reservasApi.pickup(payload)
    const venta = res.data?.reserva?.venta
    setSuccess(
      venta
        ? `Retiro registrado. Venta ${venta.codigo_unico} por ${bs(venta.total)} (${venta.metodo_pago}). Puntos ganados: +${venta.puntos_ganados}.`
        : 'Retiro registrado como venta correctamente.',
    )
    setRetiroReserva(null)
    await cargar()
  }

  return (
    <AppLayout>
      <div className="page">
        <div className="section-title">
          <div>
            <h1>Gestión de Reservas</h1>
            <p>Aprueba los carritos reservados por los clientes y registra las retiradas.</p>
          </div>
          <button className="btn" onClick={cargar}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle' }}>refresh</span>
            Actualizar
          </button>
        </div>

        <section className="metrics" style={{ marginTop: 18, marginBottom: 20 }}>
          <article className="metric">
            <span className="metric-label">PENDIENTES</span>
            <strong style={{ color: '#f59e0b' }}>{pendientesCount}</strong>
            <small>Requieren atención</small>
          </article>
          <article className="metric">
            <span className="metric-label">APROBADAS</span>
            <strong style={{ color: '#22c55e' }}>{confirmadasCount}</strong>
            <small>La solicitud vence en 12 h; aprobada, tiene 24 h para retirar</small>
          </article>
          <article className="metric">
            <span className="metric-label">TOTAL EN SISTEMA</span>
            <strong>{reservas.length}</strong>
            <small>Registradas</small>
          </article>
        </section>

        {error && (
          <div className="login-error" role="alert" style={{ marginBottom: 20 }}>
            <span className="error-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
            </span>
            <div className="error-content">{error}</div>
          </div>
        )}

        {success && (
          <div
            role="status"
            style={{
              marginBottom: 20,
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
              color: '#15803d',
              borderRadius: 10,
              padding: '12px 14px',
              fontSize: 13,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span className="material-icons" style={{ fontSize: 18 }}>check_circle</span>
            {success}
          </div>
        )}

        <div className="users-toolbar" style={{ marginBottom: 16 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por cliente, producto, código..."
            style={{ flex: 1, minWidth: 280 }}
          />
          <select className="filter" value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'pendiente' | 'aprobada')}>
            <option value="pendiente">Solo Pendientes</option>
            <option value="aprobada">Solo Aprobadas</option>
            <option value="all">Todas</option>
          </select>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>Cargando reservas…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>bookmark_outline</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron reservas</h3>
            <p style={{ color: '#777', fontSize: 14 }}>
              {search || filter !== 'all'
                ? 'No hay reservas que coincidan con los filtros seleccionados.'
                : 'No hay reservas pendientes en este momento.'}
            </p>
          </div>
        ) : (
          <article className="card" style={{ overflow: 'hidden' }}>
            <div className="table-wrapper">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f5f1eb', borderBottom: '1px solid #e5dfd7' }}>
                    <th style={{ padding: '12px 16px' }}>Código</th>
                    <th style={{ padding: '12px 16px' }}>Cliente</th>
                    <th style={{ padding: '12px 16px' }}>Productos</th>
                    <th style={{ padding: '12px 16px' }}>Uds.</th>
                    <th style={{ padding: '12px 16px' }}>Fecha Reserva</th>
                    <th style={{ padding: '12px 16px' }}>Vence</th>
                    <th style={{ padding: '12px 16px' }}>Estado</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => {
                    const { bg, text, dot } = ESTADO_COLOR[r.estado]
                    const vencida = r.fecha_expiracion ? new Date(r.fecha_expiracion) < new Date() : false
                    return (
                      <tr key={r.id_reserva} style={{ borderBottom: '1px solid #f0ece5' }}>
                        <td style={{ padding: '10px 16px', fontFamily: 'monospace', fontWeight: 600, fontSize: 12 }}>
                          {r.codigo_reserva}
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          <strong>{r.cliente || `Cliente #${r.id_cliente}`}</strong>
                        </td>
                        <td style={{ padding: '10px 16px' }} title={resumenProductos(r)}>{resumenProductos(r)}</td>
                        <td style={{ padding: '10px 16px', fontWeight: 600 }}>{r.total_unidades ?? r.items.length}</td>
                        <td style={{ padding: '10px 16px', fontSize: 12, color: '#555' }}>{fecha(r.fecha_solicitud)}</td>
                        <td style={{ padding: '10px 16px', fontSize: 12, color: vencida ? '#dc2626' : '#555' }}>
                          {fecha(r.fecha_expiracion)}
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '4px 10px',
                              background: bg,
                              color: text,
                              borderRadius: 999,
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          >
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot }} />
                            {ESTADO_LABEL[r.estado]}
                          </span>
                        </td>
                        <td style={{ padding: '10px 16px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            {r.estado === 'pendiente' && (
                              <button
                                className="btn primary"
                                style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                                onClick={() => setModalReserva(r)}
                              >
                                <span className="material-icons" style={{ fontSize: 14 }}>check</span> Aprobar
                              </button>
                            )}
                            {r.estado === 'aprobada' && (
                              <button
                                className="btn primary"
                                style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                                onClick={() => setRetiroReserva(r)}
                              >
                                <span className="material-icons" style={{ fontSize: 14 }}>inventory</span> Retirada
                              </button>
                            )}
                            <button
                              className="btn outline"
                              style={{ padding: '6px 12px', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}
                              onClick={() => setDetalleReserva(r)}
                            >
                              <span className="material-icons" style={{ fontSize: 14 }}>visibility</span> Ver
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </article>
        )}
      </div>

      {modalReserva && (
        <ConfirmarModal reserva={modalReserva} close={() => setModalReserva(null)} onConfirm={handleConfirmar} />
      )}

      {retiroReserva && (
        <RetiroModal
          reserva={retiroReserva}
          close={() => setRetiroReserva(null)}
          onConfirm={handleRegistrarRetiro}
        />
      )}

      {detalleReserva && <DetalleModal reserva={detalleReserva} close={() => setDetalleReserva(null)} />}
    </AppLayout>
  )
}

function RetiroModal({
  reserva,
  close,
  onConfirm,
}: {
  reserva: Reserva
  close: () => void
  onConfirm: (payload: ReservaRetiroPayload) => Promise<void>
}) {
  const items = reserva.items ?? []
  const [cantidades, setCantidades] = useState<Record<number, number>>(() =>
    Object.fromEntries(items.map((i) => [i.id_producto, i.cantidad])),
  )
  const [metodoPago, setMetodoPago] = useState('efectivo')
  const [monto, setMonto] = useState('')
  const [localError, setLocalError] = useState('')
  const [busy, setBusy] = useState(false)

  const lineas = items.map((item) => {
    const reservada = item.cantidad
    const entregada = Math.max(0, Math.min(cantidades[item.id_producto] ?? reservada, reservada))
    const precio = item.precio_unitario ?? 0
    return { item, reservada, entregada, subtotal: entregada * precio }
  })
  const total = lineas.reduce((acc, l) => acc + l.subtotal, 0)
  const totalUnidades = lineas.reduce((acc, l) => acc + l.entregada, 0)
  const esEfectivo = metodoPago === 'efectivo'
  const montoNum = esEfectivo ? (monto.trim() === '' ? total : Number(monto) || 0) : total
  const cambio = Math.max(0, montoNum - total)
  const insuficiente = montoNum + 0.001 < total

  const setCantidad = (id: number, valor: number) => {
    const reservada = items.find((item) => item.id_producto === id)?.cantidad ?? 0
    const safe = Math.max(0, Math.min(reservada, Math.trunc(valor) || 0))
    setCantidades((prev) => ({ ...prev, [id]: safe }))
  }

  const submit = async () => {
    if (busy) return
    if (totalUnidades === 0) {
      setLocalError('Debes entregar al menos un producto para registrar la venta.')
      return
    }
    if (insuficiente) {
      setLocalError('El monto recibido es menor al total de la venta.')
      return
    }
    setLocalError('')
    setBusy(true)
    try {
      await onConfirm({
        codigo_reserva: reserva.codigo_reserva,
        metodo_pago: metodoPago,
        monto_recibido: Number(montoNum.toFixed(2)),
        cambio: Number(cambio.toFixed(2)),
        items: lineas
          .filter((l) => l.entregada > 0)
          .map((l) => ({ product_id: l.item.id_producto, cantidad: l.entregada })),
      })
    } catch (err: unknown) {
      setLocalError(getFriendlyErrorMessage(err, 'No se pudo registrar la venta de la reserva.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" onClick={close} title="Cerrar" aria-label="Cerrar">
          <span className="material-icons" style={{ fontSize: 18 }}>close</span>
        </button>
        <h2>Registrar retiro y venta</h2>
        <p>
          Reserva <strong>{reserva.codigo_reserva}</strong> — {reserva.cliente || `Cliente #${reserva.id_cliente}`}
        </p>

        <div style={{ marginTop: 14, border: '1px solid #eee', borderRadius: 10, overflow: 'hidden' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f5f1eb', textAlign: 'left' }}>
                <th style={{ padding: '8px 10px' }}>Producto</th>
                <th style={{ padding: '8px 10px' }}>Reservado</th>
                <th style={{ padding: '8px 10px' }}>Entregado</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.item.id_producto} style={{ borderTop: '1px solid #f0ece5' }}>
                  <td style={{ padding: '8px 10px' }}>
                    {l.item.producto_nombre || `Producto #${l.item.id_producto}`}
                  </td>
                  <td style={{ padding: '8px 10px' }}>{l.reservada}</td>
                  <td style={{ padding: '8px 10px' }}>
                    <QuantityStepper
                      size="sm"
                      min={0}
                      max={l.reservada}
                      value={l.entregada}
                      onChange={(value) => setCantidad(l.item.id_producto, value)}
                      ariaLabel={`Unidades entregadas de ${l.item.producto_nombre || `producto ${l.item.id_producto}`}`}
                    />
                  </td>
                  <td style={{ padding: '8px 10px', textAlign: 'right' }}>{bs(l.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={{ fontSize: 12, color: '#666', display: 'flex', flexDirection: 'column', gap: 4 }}>
            FORMA DE VENTA
            <select value={metodoPago} onChange={(e) => setMetodoPago(e.target.value)}>
              {METODOS_PAGO.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: '#666', display: 'flex', flexDirection: 'column', gap: 4 }}>
            MONTO DADO (Bs.)
            <input
              type="number"
              min={0}
              step="0.01"
              value={esEfectivo ? monto : total.toFixed(2)}
              placeholder={total.toFixed(2)}
              disabled={!esEfectivo}
              onChange={(e) => setMonto(e.target.value)}
            />
          </label>
        </div>

        <div style={{ marginTop: 12, background: '#f8f6f0', borderRadius: 10, padding: '12px 14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
            <span>Total a pagar</span>
            <strong>{bs(total)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, marginTop: 6 }}>
            <span>Devuelto (cambio)</span>
            <strong style={{ color: insuficiente ? '#dc2626' : '#15803d' }}>{bs(cambio)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#777', marginTop: 6 }}>
            <span>Unidades a entregar</span>
            <span>{totalUnidades}</span>
          </div>
        </div>

        {localError && (
          <div className="login-error" role="alert" style={{ marginTop: 14 }}>
            <span className="error-icon" aria-hidden="true">
              <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
            </span>
            <div className="error-content">{localError}</div>
          </div>
        )}

        <div className="button-row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancelar</button>
          <button
            className="btn primary"
            onClick={submit}
            disabled={busy || totalUnidades === 0 || insuficiente}
          >
            {busy ? 'Registrando…' : 'Registrar venta y retirar'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ConfirmarModal({
  reserva,
  close,
  onConfirm,
}: {
  reserva: Reserva
  close: () => void
  onConfirm: (reserva: Reserva) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      await onConfirm(reserva)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" onClick={close} title="Cerrar" aria-label="Cerrar">
          <span className="material-icons" style={{ fontSize: 18 }}>close</span>
        </button>
        <h2>Aprobar reserva</h2>
        <p>
          Reserva <strong>{reserva.codigo_reserva}</strong> — {reserva.cliente || `Cliente #${reserva.id_cliente}`}
        </p>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
          {(reserva.items ?? []).map((i) => (
            <li key={i.id_producto}><strong>{i.cantidad}×</strong> {i.producto_nombre || `Producto #${i.id_producto}`}</li>
          ))}
        </ul>
        <div style={{ marginTop: 16, background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 12px', fontSize: 13, color: '#15803d' }}>
          <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>schedule</span>
          &nbsp;Al aprobar, el cliente tendrá <b>3 días</b> para retirar los productos.
        </div>
        <div className="button-row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={close} disabled={busy}>Cancelar</button>
          <button className="btn primary" onClick={submit} disabled={busy}>
            {busy ? 'Aprobando…' : 'Aprobar reserva'}
          </button>
        </div>
      </div>
    </div>
  )
}

function DetalleModal({ reserva, close }: { reserva: Reserva; close: () => void }) {
  const { bg, text, dot } = ESTADO_COLOR[reserva.estado]

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="modal-close-btn" onClick={close} title="Cerrar" aria-label="Cerrar">
          <span className="material-icons" style={{ fontSize: 18 }}>close</span>
        </button>
        <h2>Detalle de Reserva</h2>

        <div style={{ marginTop: 16, padding: 16, background: '#f8f6f0', borderRadius: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 13 }}>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>CÓDIGO</b>
              <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{reserva.codigo_reserva}</span>
            </div>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>ESTADO</b>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', background: bg, color: text, borderRadius: 999, fontSize: 11, fontWeight: 600 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: dot }} />
                {ESTADO_LABEL[reserva.estado]}
              </span>
            </div>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>CLIENTE</b>
              <span>{reserva.cliente || `ID ${reserva.id_cliente}`}</span>
            </div>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>UNIDADES</b>
              <span>{reserva.total_unidades ?? reserva.items.length}</span>
            </div>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>FECHA RESERVA</b>
              <span>{fecha(reserva.fecha_solicitud)}</span>
            </div>
            <div>
              <b style={{ color: '#888', display: 'block', fontSize: 11 }}>VENCIMIENTO</b>
              <span>{fecha(reserva.fecha_expiracion)}</span>
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <b style={{ color: '#888', display: 'block', fontSize: 11, marginBottom: 6 }}>PRODUCTOS</b>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
              {(reserva.items ?? []).map((i) => (
                <li key={i.id_producto}>
                  <strong>{i.cantidad}×</strong> {i.producto_nombre || `Producto #${i.id_producto}`}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="button-row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={close}>Cerrar</button>
        </div>
      </div>
    </div>
  )
}
