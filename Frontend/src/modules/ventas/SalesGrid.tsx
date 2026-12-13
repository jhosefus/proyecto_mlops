import type { SaleHistoryItem } from '../../api/api'

type SalesGridProps = {
  sales: SaleHistoryItem[]
  onView: (venta: SaleHistoryItem) => void
  /** Si se pasa, se muestra el botón "Editar" (solo administrador). */
  onEdit?: (venta: SaleHistoryItem) => void
}

/** Rejilla de ventas en formato de cartas (4 por fila en pantallas amplias). */
export function SalesGrid({ sales, onView, onEdit }: SalesGridProps) {
  return (
    <div className="sales-grid">
      {sales.map((sale) => (
        <article key={sale.id_venta} className="sale-card">
          <header className="sale-card__head">
            <span className="sale-card__id">#{sale.id_venta}</span>
            <span className="sale-card__method">{sale.metodo_pago}</span>
          </header>

          <div className="sale-card__total">Bs. {Number(sale.total).toFixed(2)}</div>

          <dl className="sale-card__meta">
            <div>
              <dt>Cliente</dt>
              <dd title={sale.cliente || 'Cliente ocasional'}>{sale.cliente || 'Cliente ocasional'}</dd>
            </div>
            <div>
              <dt>Vendedor</dt>
              <dd title={sale.vendedor || '—'}>{sale.vendedor || '—'}</dd>
            </div>
            <div>
              <dt>Fecha</dt>
              <dd>{new Date(sale.fecha_venta).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' })}</dd>
            </div>
            <div>
              <dt>Puntos</dt>
              <dd className="sale-card__points">+{sale.puntos_ganados} pts</dd>
            </div>
          </dl>

          {sale.codigo_unico && (
            <div className="sale-card__code" title={sale.codigo_unico}>{sale.codigo_unico}</div>
          )}

          <footer className="sale-card__actions">
            <button className="btn outline" onClick={() => onView(sale)}>
              <span className="material-icons" style={{ fontSize: 15 }}>visibility</span> Detalle
            </button>
            {onEdit && (
              <button className="btn" onClick={() => onEdit(sale)}>
                <span className="material-icons" style={{ fontSize: 15 }}>edit</span> Editar
              </button>
            )}
          </footer>
        </article>
      ))}
    </div>
  )
}
