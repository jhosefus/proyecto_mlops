import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { AppLayout } from '../layout/AppLayout'
import { useCart } from '../cart/CartContext'
import { navigate } from '../navigation'
import {
  salesApi,
  productsApi,
  categoriesApi,
  recommendationsApi,
  loyaltyApi,
  reservasApi,
  type CartRecommendation,
  type Product,
  type SaleHistoryItem,
  type LoyaltySummary,
  type Reserva,
  type RecommendedProduct,
  resolveImageUrl,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { Modal, ModalHeader } from '../common/Modal'
import { RecommendationDetailModal } from './RecommendationDetailModal'
import { productBenefits } from './recommendationBenefits'

export type ClientTab = 'compras' | 'catalogo'

interface ClientDashboardProps {
  initialTab?: ClientTab
}

/** Pestañas del portal. Cada una navega a su ruta real en lugar de guardar estado local. */
const CLIENT_TABS = [
  { id: 'fidelidad', label: 'Mi Fidelidad', icon: 'card_giftcard', to: '/fidelidad' },
  { id: 'catalogo', label: 'Catálogo', icon: 'storefront', to: '/catalogo' },
  { id: 'compras', label: 'Mis Compras', icon: 'shopping_bag', to: '/mis-compras' },
  { id: 'reservas', label: 'Mis Reservas', icon: 'bookmark', to: '/reservas' },
] as const

/**
 * Portal del cliente.
 *
 * La pestaña activa se deriva de la ruta (prop `initialTab`), no de estado local:
 * antes dos rutas distintas reutilizaban la misma instancia del componente y el
 * estado quedaba "pegado", por eso al pasar de Mis Compras a Catálogo no cambiaba
 * nada hasta desmontarlo (p. ej. yendo a otra página). Los botones navegan a su
 * ruta, así el menú lateral y la URL también quedan sincronizados.
 */
export function ClientDashboard({ initialTab = 'compras' }: ClientDashboardProps) {
  const { user } = useAuth()
  const activeTab = initialTab

  return (
    <AppLayout>
      <div className="page">
        <section className="hero client-hero">
          <span className="eyebrow">
            <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 4 }}>store</span>
            PORTAL DEL CLIENTE
          </span>
          <h1>Hola, {user?.nombre || user?.email.split('@')[0]}!</h1>
          <p>
            Bienvenido a tu espacio personalizado de Bolivia Fitness. Gestiona tu historial de compras,
            reserva suplementos recomendados y sigue tus pedidos.
          </p>

          <div className="client-tabs-nav">
            {CLIENT_TABS.map((tab) => (
              <button
                key={tab.id}
                className={`client-tab-btn ${activeTab === tab.id ? 'active' : ''}`}
                onClick={() => navigate(tab.to)}
              >
                <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>{tab.icon}</span>
                {tab.label}
              </button>
            ))}
          </div>
        </section>

        {activeTab === 'compras' ? <MisComprasTab /> : <CatalogoTab />}
      </div>
    </AppLayout>
  )
}

function MisComprasTab() {
  const [selectedReceipt, setSelectedReceipt] = useState<string | null>(null)
  const [purchases, setPurchases] = useState<SaleHistoryItem[]>([])
  const [loyalty, setLoyalty] = useState<LoyaltySummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [res, loyaltyRes] = await Promise.all([salesApi.myPurchases(), loyaltyApi.myPoints()])
      setPurchases(res.data)
      setLoyalty(loyaltyRes.data)
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, 'No fue posible cargar tu historial de compras.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { cargar() }, [cargar])

  const totalSpent = purchases.reduce((sum, p) => sum + (p.total || 0), 0)
  const puntosDisponibles = loyalty?.puntos_fidelidad ?? 0
  const descuentoActual = loyalty?.descuento_disponible ?? 0
  const siguiente = loyalty?.siguiente_tramo ?? null
  const selectedOrder = purchases.find((purchase) => String(purchase.id_venta) === selectedReceipt) ?? null

  if (loading) {
    return <div className="card" style={{ padding: 28, textAlign: 'center', marginTop: 24 }}>Cargando tu historial de compras...</div>
  }

  if (error) {
    return (
      <div className="login-error" role="alert" style={{ marginTop: 20 }}>
        <span className="error-icon" aria-hidden="true"><span className="material-icons" style={{ fontSize: 18 }}>warning</span></span>
        <div className="error-content">{error}</div>
        <div style={{ marginTop: 12 }}><button className="btn" onClick={cargar}>Reintentar</button></div>
      </div>
    )
  }

  return (
    <div className="client-view-container" style={{ marginTop: 24 }}>
      <section className="metrics">
        <article className="metric"><span className="metric-label">TOTAL INVERTIDO</span><strong>Bs. {totalSpent.toLocaleString('es-BO', { minimumFractionDigits: 2 })}</strong><small style={{ color: '#ff6255' }}>En {purchases.length} pedidos</small></article>
        <article className="metric"><span className="metric-label">PUNTOS DISPONIBLES</span><strong>{puntosDisponibles} pts</strong><small style={{ color: '#d97706' }}>Tope: {loyalty?.max_puntos ?? 1000} pts</small></article>
        <article className="metric"><span className="metric-label">DESCUENTO ACTUAL</span><strong>{descuentoActual}%</strong><small style={{ color: '#28a882' }}>{descuentoActual > 0 ? `Canje de ${descuentoActual * 10} pts por unidad de venta` : 'Cada 100 pts = 10%'}</small></article>
        <article className="metric"><span className="metric-label">PROXIMO CANJE</span><strong style={{ fontSize: 20, marginTop: 12 }}>{siguiente ? `${siguiente.porcentaje}%` : 'Maximo 30%'}</strong><small style={{ color: '#6366f1' }}>{siguiente ? `Te faltan ${siguiente.puntos_faltantes} pts` : 'Descuento maximo desbloqueado'}</small></article>
      </section>

      {descuentoActual > 0 && (
        <div className="login-success" role="status" style={{ marginTop: 18 }}>
          <span className="success-icon" aria-hidden="true">
            <span className="material-icons" style={{ fontSize: 18 }}>redeem</span>
          </span>
          <div className="success-content">
            Puedes canjear <b>{descuentoActual * 10} puntos</b> por un <b>{descuentoActual}%</b> de descuento en tu proxima compra. El canje se aplica al registrar la venta.
          </div>
        </div>
      )}

      <article className="card" style={{ marginTop: 20 }}>
        <div className="card-head" style={{ borderBottom: '1px solid #eee', paddingBottom: 14 }}>
          <div><h2>Historial de Compras y Pedidos</h2><p>Detalle de todas las adquisiciones realizadas en nuestras sucursales y online.</p></div>
        </div>
        <div className="purchases-list" style={{ display: 'grid', gap: 16, marginTop: 16 }}>
          {purchases.length === 0 ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#777' }}>
              <span className="material-icons" style={{ fontSize: 40 }}>receipt_long</span>
              <h3 style={{ margin: '12px 0 6px' }}>No tienes compras registradas</h3>
              <p>Tus compras apareceran aqui automaticamente.</p>
            </div>
          ) : (
            purchases.map((order) => (
              <div key={order.id_venta} className="purchase-card">
                <div className="purchase-card-header">
                  <div>
                    <span className="order-id">ORDEN #{order.id_venta}</span>
                    <span className="order-date">{new Date(order.fecha_venta).toLocaleDateString('es-BO', { dateStyle: 'long' })}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="state-badge" style={{ background: '#dcfce7', color: '#15803d' }}>Entregado</span>
                    <button className="btn" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => setSelectedReceipt(String(order.id_venta))}>Ver Recibo</button>
                  </div>
                </div>
                <div className="purchase-card-items">
                  {order.items?.map((item, idx) => (
                    <div key={idx} className="purchase-item-row">
                      <span><strong>{item.cantidad}x</strong> {item.nombre}</span>
                      <b>Bs. {Number(item.precio_unitario).toFixed(2)}</b>
                    </div>
                  )) ?? []}
                </div>
                <div className="purchase-card-footer">
                  <div style={{ fontSize: 12, color: '#777' }}>Metodo de pago: <b>{order.metodo_pago}</b> | Ganaste: <b style={{ color: '#ff6255' }}>+{order.puntos_ganados} puntos</b>{(order.descuento_porcentaje ?? 0) > 0 && <> | Canje: <b style={{ color: '#15803d' }}>-{order.descuento_porcentaje}% (-Bs. {Number(order.descuento_monto ?? 0).toFixed(2)})</b></>}</div>
                  <div className="purchase-total">Total: <strong>Bs. {Number(order.total).toFixed(2)}</strong></div>
                </div>
              </div>
            ))
          )}
        </div>
      </article>

      {selectedReceipt && selectedOrder && (
        <Modal onClose={() => setSelectedReceipt(null)} maxWidth={440} ariaLabel="Comprobante de compra">
          <ModalHeader
            icon="receipt_long"
            title="Comprobante de compra"
            subtitle={`Orden #${selectedOrder.id_venta}`}
          />
          <div className="receipt-box">
            <div className="receipt-row">
              <span>Fecha</span>
              <b>{new Date(selectedOrder.fecha_venta).toLocaleDateString('es-BO', { dateStyle: 'long' })}</b>
            </div>
            <div className="receipt-row">
              <span>Método de pago</span>
              <b style={{ textTransform: 'capitalize' }}>{selectedOrder.metodo_pago}</b>
            </div>
            <div className="receipt-row">
              <span>Puntos ganados</span>
              <b style={{ color: '#d97706' }}>+{selectedOrder.puntos_ganados ?? 0}</b>
            </div>
            {(selectedOrder.descuento_porcentaje ?? 0) > 0 && (
              <div className="receipt-row">
                <span>Descuento aplicado</span>
                <b style={{ color: '#15803d' }}>-{selectedOrder.descuento_porcentaje}%</b>
              </div>
            )}
            <div className="receipt-row receipt-row--total">
              <span>Total</span>
              <b>Bs. {Number(selectedOrder.total).toFixed(2)}</b>
            </div>
          </div>
          <div className="button-row" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => setSelectedReceipt(null)}>Cerrar comprobante</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/**
 * Catálogo + recomendaciones en una sola vista.
 *
 * Arriba se muestran los productos recomendados para el perfil del cliente; abajo,
 * el catálogo completo. Tanto unos como otros se agregan al mismo carrito, que se
 * confirma como una única reserva (un código).
 */
function CatalogoTab() {
  const cart = useCart()
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<{ id_categoria: number; nombre: string }[]>([])
  const [rec, setRec] = useState<CartRecommendation | null>(null)
  const [loyalty, setLoyalty] = useState<LoyaltySummary | null>(null)
  const [activeReserva, setActiveReserva] = useState<Reserva | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [noticeKind, setNoticeKind] = useState<'ok' | 'warn'>('ok')

  const showNotice = useCallback((text: string, kind: 'ok' | 'warn' = 'ok', ms = 3000) => {
    setNotice(text)
    setNoticeKind(kind)
    window.setTimeout(() => setNotice(''), ms)
  }, [])

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    const [prodRes, catRes, recRes, resRes, loyaltyRes] = await Promise.allSettled([
      productsApi.list(),
      categoriesApi.list(),
      recommendationsApi.forMe(),
      reservasApi.myReservas(),
      loyaltyApi.myPoints(),
    ])
    if (prodRes.status === 'fulfilled') setProducts(prodRes.value.data)
    if (catRes.status === 'fulfilled') setCategories(catRes.value.data)
    if (recRes.status === 'fulfilled') setRec(recRes.value.data)
    if (loyaltyRes.status === 'fulfilled') setLoyalty(loyaltyRes.value.data)
    if (resRes.status === 'fulfilled') {
      // Sólo se puede tener una reserva en curso: se bloquea crear otra hasta retirarla.
      setActiveReserva(
        resRes.value.data.find((r) => r.estado === 'pendiente' || r.estado === 'aprobada') ?? null,
      )
    }
    if (prodRes.status === 'rejected') {
      setError(getFriendlyErrorMessage(prodRes.reason, 'No fue posible cargar el catálogo.'))
    } else if (recRes.status === 'rejected') {
      // Las recomendaciones son un extra: si fallan, el catálogo sigue disponible.
      setRec(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => { cargar() }, [cargar])

  const filteredProducts = useMemo(() => products.filter((p) => {
    const matchesCat = selectedCategory === 'all' || String(p.id_categoria) === selectedCategory
    const term = search.toLowerCase()
    const matchesSearch = p.nombre.toLowerCase().includes(term) || (p.descripcion ?? '').toLowerCase().includes(term)
    return matchesCat && matchesSearch
  }), [products, selectedCategory, search])

  const addToCart = useCallback((product: { id_producto: number; nombre: string; precio: number; url_imagen?: string | null }) => {
    if (activeReserva) {
      showNotice(`Ya tienes una reserva en curso (${activeReserva.codigo_reserva}). Debes retirarla antes de reservar otra vez.`, 'warn', 4000)
      return
    }
    if (cart.remaining <= 0) {
      showNotice(`Ya alcanzaste el máximo de ${cart.maxUnits} productos por reserva.`, 'warn', 4000)
      return
    }
    // El stock máximo del producto limita cuánto se puede reservar de cada uno.
    const stock = products.find((p) => p.id_producto === product.id_producto)?.stock_total
    const yaEnCarrito = cart.items.find((i) => i.id_producto === product.id_producto)?.cantidad ?? 0
    if (stock != null && yaEnCarrito >= stock) {
      showNotice(`No hay más stock de "${product.nombre}" (máx. ${stock} uds.).`, 'warn', 4000)
      return
    }
    cart.add({ ...product, stock })
    showNotice(`"${product.nombre}" se agregó a tu reserva.`)
  }, [cart, activeReserva, products, showNotice])

  if (loading) return <div style={{ padding: 40, textAlign: 'center', color: '#888' }}><span className="material-icons" style={{ fontSize: 36 }}>hourglass_top</span><p>Cargando catálogo y recomendaciones...</p></div>

  if (error) return <div className="login-error" role="alert" style={{ marginTop: 20 }}><span className="error-icon" aria-hidden="true"><span className="material-icons" style={{ fontSize: 18 }}>warning</span></span><div className="error-content">{error}</div><div style={{ marginTop: 12 }}><button className="btn" onClick={cargar}>Reintentar</button></div></div>

  return (
    <div className="client-view-container" style={{ marginTop: 24 }}>
      {notice && (
        <div className={noticeKind === 'ok' ? 'login-success' : 'login-error'} role="status" style={{ marginBottom: 18 }}>
          <span className={noticeKind === 'ok' ? 'success-icon' : 'error-icon'} aria-hidden="true">
            <span className="material-icons" style={{ fontSize: 18 }}>{noticeKind === 'ok' ? 'check_circle' : 'warning'}</span>
          </span>
          <div className={noticeKind === 'ok' ? 'success-content' : 'error-content'}>{notice}</div>
          <button className="btn outline" style={{ marginLeft: 'auto' }} onClick={cart.open}>Ver carrito ({cart.count})</button>
        </div>
      )}

      {activeReserva && (
        <div className="cart-active-banner" role="status">
          <span className="material-icons" style={{ fontSize: 20 }}>bookmark_added</span>
          <div>
            Tienes una reserva en curso <b>{activeReserva.codigo_reserva}</b> ({activeReserva.estado}).
            Debes retirarla (o esperar a que venza) antes de crear otra.
          </div>
          <button className="btn" onClick={() => navigate('/reservas')}>Ver mis reservas</button>
        </div>
      )}

      {rec && (
        <RecomendacionesStrip
          rec={rec}
          onAdd={addToCart}
          onDismiss={(productId) => setRec((current) => current ? {
            ...current,
            productos: current.productos.filter((item) => item.id_producto !== productId),
          } : current)}
          disabled={!!activeReserva}
          discount={loyalty?.descuento_disponible ?? 0}
        />
      )}

      <div className="catalog-category-bar">
        <button key="all" className={'cat-pill ' + (selectedCategory === 'all' ? 'active' : '')} onClick={() => setSelectedCategory('all')}>Todos los Productos</button>
        {categories.map((c) => (
          <button key={c.id_categoria} className={'cat-pill ' + (selectedCategory === String(c.id_categoria) ? 'active' : '')} onClick={() => setSelectedCategory(String(c.id_categoria))}>{c.nombre}</button>
        ))}
      </div>

      <div className="users-toolbar" style={{ marginTop: 16 }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por nombre de producto, sabor o tipo de suplemento..." />
        <span style={{ fontSize: 13, color: '#777', alignSelf: 'center' }}>{filteredProducts.length} producto{filteredProducts.length !== 1 ? 's' : ''} disponible{filteredProducts.length !== 1 ? 's' : ''}</span>
      </div>

      <div className="catalog-grid" style={{ marginTop: 20 }}>
        {filteredProducts.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc', gridColumn: '1 / -1' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>inventory_2</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron productos</h3>
            <p style={{ color: '#777', fontSize: 14 }}>{search || selectedCategory !== 'all' ? 'No hay productos que coincidan con los filtros seleccionados.' : 'Aun no hay productos registrados.'}</p>
          </div>
        ) : (
          filteredProducts.map((p) => {
            const imgUrl = resolveImageUrl(p.url_imagen)
            const isOutOfStock = (p.stock_total ?? 0) <= 0
            const isLowStock = (p.stock_total ?? 0) > 0 && (p.stock_total ?? 0) <= 10
            return (
              <article key={p.id_producto} className="catalog-card">
                <div className="catalog-card-header">
                  <div style={{ width: 64, height: 64, borderRadius: 8, overflow: 'hidden', background: '#f5f1eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {imgUrl ? <img src={imgUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span className="material-icons" style={{ fontSize: 28, color: '#c9bfae' }}>medication</span>}
                  </div>
                  <span className="product-badge">{p.categoria || 'General'}</span>
                </div>
                <h3 className="catalog-card-title">{p.nombre}</h3>
                {p.descripcion && <p className="catalog-card-flavor" style={{ marginTop: 4 }}>{p.descripcion}</p>}
                <div className="catalog-card-footer">
                  <div><span className="catalog-price">Bs. {Number(p.precio_venta_base).toFixed(2)}</span><span className="catalog-points">+{p.puntos_por_unidad ?? 5} pts</span></div>
                  <button
                    className="btn primary"
                    style={{ padding: '8px 14px', fontSize: 12 }}
                    onClick={() => addToCart({ id_producto: p.id_producto, nombre: p.nombre, precio: Number(p.precio_venta_base), url_imagen: p.url_imagen })}
                    disabled={isOutOfStock || !!activeReserva}
                    title={activeReserva ? 'Ya tienes una reserva en curso' : undefined}
                  >
                    <span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle' }}>add_shopping_cart</span>
                    &nbsp;{isOutOfStock ? 'Agotado' : 'Reservar'}
                  </button>
                </div>
                <div style={{ marginTop: 8, fontSize: 11, color: isOutOfStock ? '#dc2626' : '#15803d' }}>
                  {isOutOfStock
                    ? 'Agotado'
                    : `Stock máximo: ${p.stock_total} uds.${isLowStock ? ' · stock bajo' : ''}`}
                </div>
              </article>
            )
          })
        )}
      </div>
    </div>
  )
}

/** Banda superior con los productos recomendados para este cliente. */
function RecomendacionesStrip({
  rec,
  onAdd,
  onDismiss,
  disabled,
  discount = 0,
}: {
  rec: CartRecommendation
  onAdd: (p: { id_producto: number; nombre: string; precio: number; url_imagen?: string | null }) => void
  onDismiss: (productId: number) => void
  disabled?: boolean
  discount?: number
}) {
  const [detail, setDetail] = useState<RecommendedProduct | null>(null)

  if (rec.productos.length === 0) return null

  return (
    <section className="rec-strip">
      <div className="rec-strip__head">
        <div>
          <span className="eyebrow" style={{ background: '#fff', color: '#ff6255' }}>
            <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>auto_awesome</span>
            &nbsp;RECOMENDADO PARA TI
          </span>
          <h2>Empieza por lo que mejor encaja contigo</h2>
          <p>Elegidos según tu perfil y con stock disponible hoy.</p>
          {rec.restricciones_aplicadas.length > 0 && (
            <div className="rec-restriction-chips">
              {rec.restricciones_aplicadas.map((restriccion, index) => (
                <span key={index} className="rec-restriction-chip">{restriccion}</span>
              ))}
            </div>
          )}
        </div>
        {rec.advertencias.length > 0 && (
          <div className="rec-strip__warning">
            <span className="material-icons" style={{ fontSize: 15 }}>warning</span>
            {rec.advertencias[0]}
          </div>
        )}
      </div>

      <div className="rec-strip__grid">
        {rec.productos.map((p) => {
          const img = resolveImageUrl(p.url_imagen)
          const benefits = productBenefits(p).slice(0, 2)
          const price = Number(p.precio)
          return (
            <article
              key={p.id_producto}
              className="rec-mini-card"
              role="button"
              tabIndex={0}
              onClick={() => setDetail(p)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  setDetail(p)
                }
              }}
            >
              <div className="rec-mini-card__photo">
                {img ? <img src={img} alt="" /> : <span className="material-icons" style={{ fontSize: 24, color: '#c9bfae' }}>medication</span>}
              </div>
              <div className="rec-mini-card__body">
                <span className="match-badge">{p.categoria_tecnica || p.categoria}</span>
                <strong>{p.nombre}</strong>
                <small>
                  {discount > 0 ? (
                    <>
                      <s>Bs. {price.toFixed(2)}</s> Bs. {(price * (1 - discount / 100)).toFixed(2)} (-{discount}%)
                    </>
                  ) : (
                    <>Bs. {price.toFixed(2)}</>
                  )}
                  {' '}· +{p.puntos_por_unidad ?? 5} pts
                </small>
                <div className="rec-mini-card__benefits">
                  {benefits.map((benefit) => (
                    <span key={benefit.title} className="benefit-chip">
                      <span className="material-icons" aria-hidden="true">{benefit.icon}</span>
                      {benefit.title}
                    </span>
                  ))}
                </div>
              </div>
              <button
                className="btn primary rec-mini-card__cta"
                onClick={(event) => {
                  event.stopPropagation()
                  setDetail(p)
                }}
                disabled={disabled}
              >
                Ver
              </button>
            </article>
          )
        })}
      </div>

      {detail && (
        <RecommendationDetailModal
          product={detail}
          discount={discount}
          disabled={disabled}
          onClose={() => setDetail(null)}
          onDismiss={onDismiss}
          onReserve={(product) => onAdd({
            id_producto: product.id_producto,
            nombre: product.nombre,
            precio: Number(product.precio),
            url_imagen: product.url_imagen,
          })}
        />
      )}
    </section>
  )
}
