import { useCallback, useEffect, useState } from 'react'
import { salesApi, type SaleHistoryItem } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { AppLayout } from '../layout/AppLayout'
import { Pagination } from '../common/Pagination'
import { DetalleVentaModal } from './DetalleVentaModal'
import { SalesGrid } from './SalesGrid'
import { VentaFormModal } from './VentaFormModal'
import { etiquetaPago } from './pagos'

/** Registros por página por defecto (el selector permite 20, 50 o 100). */
const PAGE_SIZE = 20

export function VentasAdminPage() {
  const [sales, setSales] = useState<SaleHistoryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [filter, setFilter] = useState<'all' | 'today' | 'week' | 'month'>('all')
  const [pagoFilter, setPagoFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)
  const [selectedSale, setSelectedSale] = useState<SaleHistoryItem | null>(null)
  const [editingSale, setEditingSale] = useState<SaleHistoryItem | null>(null)
  const [saleOpen, setSaleOpen] = useState(false)

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await salesApi.allSales()
      setSales(res.data)
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, 'No fue posible cargar las ventas.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { cargar() }, [cargar])

  const filtered = sales.filter((s) => {
    const matchesSearch = String(s.id_venta).includes(search) ||
      (s.cliente && s.cliente.toLowerCase().includes(search.toLowerCase())) ||
      (s.vendedor && s.vendedor.toLowerCase().includes(search.toLowerCase())) ||
      (s.codigo_unico && s.codigo_unico.toLowerCase().includes(search.toLowerCase()))

    const matchesPago = pagoFilter === 'all' || (s.metodo_pago || '') === pagoFilter
    if (!matchesSearch || !matchesPago) return false

    if (filter === 'all') return true

    const saleDate = new Date(s.fecha_venta)
    const now = new Date()
    if (filter === 'today') {
      return saleDate.toDateString() === now.toDateString()
    }
    if (filter === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000)
      return saleDate >= weekAgo
    }
    if (filter === 'month') {
      return saleDate.getMonth() === now.getMonth() && saleDate.getFullYear() === now.getFullYear()
    }
    return true
  })

  const metodosPago = Array.from(new Set(sales.map((s) => s.metodo_pago).filter(Boolean)))

  const totalVentas = filtered.reduce((sum, s) => sum + (s.total || 0), 0)
  const totalPuntos = filtered.reduce((sum, s) => sum + (s.puntos_ganados || 0), 0)
  const ticketPromedio = filtered.length > 0 ? totalVentas / filtered.length : 0
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visibleSales = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  return (
    <AppLayout>
      <div className="page">
        <div className="section-title">
          <div>
            <h1>Ventas - Panel de Administración</h1>
            <p>Vista general de todas las transacciones del sistema.</p>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn" onClick={cargar}>
              <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle' }}>refresh</span>
              Actualizar
            </button>
            <button className="btn primary" onClick={() => { setSuccess(''); setSaleOpen(true) }}>
              <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 5 }}>add_shopping_cart</span>
              Registrar venta
            </button>
          </div>
        </div>

        {/* KPIs */}
        <section className="metrics" style={{ marginTop: 18, marginBottom: 20 }}>
          <article className="metric">
            <span className="metric-label">TOTAL VENTAS</span>
            <strong>Bs. {totalVentas.toLocaleString('es-BO', { minimumFractionDigits: 2 })}</strong>
            <small>{filtered.length} transacciones</small>
          </article>
          <article className="metric">
            <span className="metric-label">TICKET PROMEDIO</span>
            <strong>Bs. {ticketPromedio.toLocaleString('es-BO', { minimumFractionDigits: 2 })}</strong>
            <small>Por transacción</small>
          </article>
          <article className="metric">
            <span className="metric-label">PUNTOS OTORGADOS</span>
            <strong><span className="material-icons" style={{ fontSize: 18, verticalAlign: '-3px', marginRight: 4 }}>stars</span>{totalPuntos} pts</strong>
            <small>En el período</small>
          </article>
          <article className="metric">
            <span className="metric-label">MÉTODOS DE PAGO</span>
            <strong>{new Set(filtered.map(s => s.metodo_pago)).size}</strong>
            <small>Tipos distintos</small>
          </article>
        </section>

        {success && <div className="login-success" role="status" style={{ marginBottom: 20 }}><span className="success-icon">OK</span><div className="success-content">{success}</div></div>}

        {error && (
          <div className="login-error" role="alert" style={{ marginBottom: 20 }}>
            <span className="error-icon" aria-hidden="true"><span className="material-icons" style={{ fontSize: 18 }}>warning</span></span>
            <div className="error-content">{error}</div>
          </div>
        )}

        {/* Filtros */}
        <div className="users-toolbar" style={{ marginBottom: 16 }}>
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            placeholder="⌕ Buscar por ID, cliente, vendedor o comprobante..."
            style={{ flex: 1, minWidth: 280 }}
          />
          <select className="filter" value={filter} onChange={(e) => { setFilter(e.target.value as 'all' | 'today' | 'week' | 'month'); setPage(1) }}>
            <option value="all">Todas</option>
            <option value="today">Hoy</option>
            <option value="week">Esta semana</option>
            <option value="month">Este mes</option>
          </select>
          <select className="filter" value={pagoFilter} onChange={(e) => { setPagoFilter(e.target.value); setPage(1) }}>
            <option value="all">Todas las formas de pago</option>
            {metodosPago.map((m) => (
              <option key={m} value={m}>{etiquetaPago(m)}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>Cargando ventas…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>point_of_sale</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron ventas</h3>
            <p style={{ color: '#777', fontSize: 14 }}>
              {search || filter !== 'all' || pagoFilter !== 'all'
                ? 'No hay ventas que coincidan con los filtros seleccionados.'
                : 'No hay ventas registradas en el sistema.'}
            </p>
          </div>
        ) : (
          <>
            <SalesGrid sales={visibleSales} onView={setSelectedSale} onEdit={setEditingSale} />
            <Pagination
              page={currentPage}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
              label="ventas"
            />
          </>
        )}

      </div>

      {selectedSale && (
        <DetalleVentaModal
          venta={selectedSale}
          close={() => setSelectedSale(null)}
        />
      )}
      {editingSale && (
        <VentaFormModal
          venta={editingSale}
          close={() => setEditingSale(null)}
          complete={(message) => { setEditingSale(null); setSuccess(message); void cargar() }}
        />
      )}
      {saleOpen && (
        <VentaFormModal
          close={() => setSaleOpen(false)}
          complete={(message) => { setSaleOpen(false); setSuccess(message); void cargar() }}
        />
      )}
    </AppLayout>
  )
}
