import type { SaleHistoryItem } from '../../api/api'

/**
 * Detalle de una venta. Se usa tanto en el panel de administración como en el de
 * empleado; el vendedor solo se muestra cuando la venta lo trae resuelto.
 */
export function DetalleVentaModal({
  venta,
  close,
}: {
  venta: SaleHistoryItem
  close: () => void
}) {
  const descuentoPct = venta.descuento_porcentaje ?? 0
  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal" style={{ maxWidth: 600 }}>
        <button
          type="button"
          className="modal-close-btn"
          onClick={close}
          title="Cerrar"
          aria-label="Cerrar"
        >
          <span className="material-icons" style={{ fontSize: 18 }}>close</span>
        </button>
        <h2>Detalle de Venta #{venta.id_venta}</h2>
        <p style={{ color: '#777', marginBottom: 16 }}>{new Date(venta.fecha_venta).toLocaleString('es-BO', { dateStyle: 'full', timeStyle: 'short' })}</p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20, padding: 16, background: '#f8f6f0', borderRadius: 8 }}>
          <div>
            <b style={{ color: '#888', display: 'block', fontSize: 11 }}>CLIENTE</b>
            <span>{venta.cliente || 'Cliente ocasional'}</span>
          </div>
          <div>
            <b style={{ color: '#888', display: 'block', fontSize: 11 }}>VENDEDOR</b>
            <span>{venta.vendedor || '—'}</span>
          </div>
          <div>
            <b style={{ color: '#888', display: 'block', fontSize: 11 }}>MÉTODO DE PAGO</b>
            <span>{venta.metodo_pago}</span>
          </div>
          <div>
            <b style={{ color: '#888', display: 'block', fontSize: 11 }}>PUNTOS GANADOS</b>
            <span style={{ color: '#d97706', fontWeight: 700 }}>+{venta.puntos_ganados} pts</span>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 12, fontSize: 14 }}>Productos</h3>
          {venta.items && venta.items.length > 0 ? (
            <div style={{ display: 'grid', gap: 8 }}>
              {venta.items.map((item, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 12, padding: '10px 12px', background: '#fff', border: '1px solid #e5dfd7', borderRadius: 6 }}>
                  <div>
                    <strong>{item.nombre}</strong>
                    <small style={{ display: 'block', color: '#777' }}>{item.cantidad} x Bs. {Number(item.precio_unitario).toFixed(2)}</small>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <span style={{ color: '#666' }}>Subtotal:</span>
                    <strong style={{ display: 'block' }}>Bs. {Number(item.subtotal).toFixed(2)}</strong>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ color: '#777', fontSize: 13 }}>No hay detalle de productos disponible.</p>
          )}
        </div>

        {descuentoPct > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#15803d', marginBottom: 4 }}>
            <span>Descuento por canje ({descuentoPct}%)</span>
            <span>-Bs. {Number(venta.descuento_monto ?? 0).toFixed(2)}</span>
          </div>
        )}
        {venta.subtotal != null && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#666' }}>
            <span>Subtotal</span>
            <span>Bs. {Number(venta.subtotal).toFixed(2)}</span>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 16, borderTop: '1px solid #e5dfd7', fontSize: 15 }}>
          <span>Total:</span>
          <strong style={{ fontSize: 20, color: '#15803d' }}>Bs. {Number(venta.total).toFixed(2)}</strong>
        </div>
        {(venta.puntos_canjeados ?? 0) > 0 && (
          <div style={{ marginTop: 6, fontSize: 12, color: '#666', textAlign: 'right' }}>
            Canje: {venta.puntos_canjeados} puntos
          </div>
        )}
        {venta.codigo_unico && (
          <div style={{ marginTop: 6, fontSize: 12, color: '#666', textAlign: 'right' }}>
            Comprobante: <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{venta.codigo_unico}</span>
          </div>
        )}

        <div className="button-row" style={{ marginTop: 20, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={close}>Cerrar</button>
        </div>
      </div>
    </div>
  )
}
