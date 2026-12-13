import { useEffect, useMemo, useState } from 'react'
import {
  clientsApi,
  inventoryApi,
  productsApi,
  resolveImageUrl,
  salesApi,
  type AvailableLot,
  type Client,
  type Product,
  type SaleHistoryItem,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { Alert, Modal, ModalHeader } from '../common/Modal'
import { QuantityStepper } from '../common/QuantityStepper'
import { NuevoClienteModal } from './NuevoClienteModal'

type VentaFormModalProps = {
  close: () => void
  complete: (message: string) => void
  /** Si se recibe una venta, el modal funciona en modo edición (admin). */
  venta?: SaleHistoryItem | null
}

type Linea = { lot: AvailableLot; quantity: number }

const categoryOf = (lot: AvailableLot, products: Map<number, Product>) =>
  products.get(lot.id_producto)?.categoria || 'Sin categoría'

const METODOS_PAGO = [
  { value: 'efectivo', label: 'Efectivo', icon: 'payments' },
  { value: 'tarjeta', label: 'Tarjeta', icon: 'credit_card' },
  { value: 'transferencia', label: 'Transferencia', icon: 'account_balance' },
  { value: 'qr', label: 'QR', icon: 'qr_code_2' },
]

/**
 * Formulario de venta: registra una nueva o edita una existente.
 *
 * Incluye:
 * - Selección de productos con categorías desplegables (ej. Proteína aislada de suero).
 * - Selector de clientes en cartas con buscador y filtros.
 * - Registro directo de clientes casuales (para recibo) o frecuentes (con cuenta y envío de contraseña).
 */
export function VentaFormModal({ close, complete, venta }: VentaFormModalProps) {
  const editando = Boolean(venta)
  const [lots, setLots] = useState<AvailableLot[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [items, setItems] = useState<Linea[]>([])
  const [lotQty, setLotQty] = useState<Record<number, number>>({})
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({})

  // Clientes y nuevo registro
  const [clientId, setClientId] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [clientFilter, setClientFilter] = useState<'all' | 'points' | 'frequent'>('all')
  const [newClientModalOpen, setNewClientModalOpen] = useState(false)
  const [clientSuccessMsg, setClientSuccessMsg] = useState('')

  const [payment, setPayment] = useState('efectivo')
  const [montoRecibido, setMontoRecibido] = useState('')
  const [puntosCanje, setPuntosCanje] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([inventoryApi.availableLots(), clientsApi.list(), productsApi.list()])
      .then(([lotResponse, clientResponse, productResponse]) => {
        const disponibles = lotResponse.data
        setLots(disponibles)
        setProducts(productResponse.data)
        setClients(clientResponse.data)

        // Por defecto, las categorías vienen colapsadas (ocultas)
        setOpenCategories({})

        if (venta) {
          setClientId(venta.id_cliente ? String(venta.id_cliente) : '')
          setPayment(venta.metodo_pago)
          setPuntosCanje(venta.puntos_canjeados ?? 0)
          if (venta.monto_recibido != null) {
            setMontoRecibido(String(venta.monto_recibido))
          }
          const porLote = new Map(disponibles.map((lot) => [lot.id_lote, lot]))
          setItems(
            (venta.items ?? []).map((item) => {
              const lot = porLote.get(item.id_lote)
              const base: AvailableLot = lot
                ? { ...lot, cantidad_actual: lot.cantidad_actual + item.cantidad }
                : {
                    id_lote: item.id_lote,
                    id_producto: 0,
                    producto_nombre: item.nombre,
                    cantidad_actual: item.cantidad,
                    fecha_vencimiento: '',
                    precio_venta_base: item.precio_unitario,
                  }
              return { lot: base, quantity: item.cantidad }
            }),
          )
        }
      })
      .catch((err: unknown) => setError(getFriendlyErrorMessage(err, 'No se pudo cargar el inventario para vender.')))
      .finally(() => setLoading(false))
  }, [])

  const productById = useMemo(() => new Map(products.map((product) => [product.id_producto, product])), [products])

  const categorias = useMemo(() => {
    const names = new Set<string>()
    lots.forEach((lot) => {
      const name = productById.get(lot.id_producto)?.categoria
      if (name) names.add(name)
    })
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [lots, productById])

  const filteredLots = useMemo(() => {
    const term = search.trim().toLowerCase()
    return lots.filter((lot) => {
      const category = categoryOf(lot, productById)
      const matchesCategory = categoryFilter === 'all' || category === categoryFilter
      const matchesSearch = !term || lot.producto_nombre.toLowerCase().includes(term) || category.toLowerCase().includes(term)
      return matchesCategory && matchesSearch
    })
  }, [lots, search, categoryFilter, productById])

  /** Agrupa las tarjetas por categoría */
  const groupedLots = useMemo(() => {
    const groups = new Map<string, AvailableLot[]>()
    filteredLots.forEach((lot) => {
      const category = categoryOf(lot, productById)
      const list = groups.get(category) ?? []
      list.push(lot)
      groups.set(category, list)
    })
    return [...groups.entries()]
  }, [filteredLots, productById])

  const toggleCategory = (cat: string) => {
    setOpenCategories((prev) => ({
      ...prev,
      [cat]: !prev[cat],
    }))
  }

  const expandAllCategories = () => {
    const allOpen: Record<string, boolean> = {}
    categorias.forEach((c) => { allOpen[c] = true })
    setOpenCategories(allOpen)
  }

  const collapseAllCategories = () => {
    const allClosed: Record<string, boolean> = {}
    categorias.forEach((c) => { allClosed[c] = false })
    setOpenCategories(allClosed)
  }

  // Filtrado de clientes para las cartas
  const filteredClients = useMemo(() => {
    const term = clientSearch.trim().toLowerCase()
    return clients.filter((c) => {
      const fullName = `${c.nombre} ${c.apellido}`.toLowerCase()
      const doc = (c.numero_documento || '').toLowerCase()
      const email = (c.email || '').toLowerCase()
      const phone = (c.telefono || '').toLowerCase()

      const matchesSearch = !term || fullName.includes(term) || doc.includes(term) || email.includes(term) || phone.includes(term)

      if (!matchesSearch) return false

      if (clientFilter === 'points') {
        return (c.puntos_fidelidad || 0) > 0
      }
      if (clientFilter === 'frequent') {
        return Boolean(c.email)
      }
      return true
    })
  }, [clients, clientSearch, clientFilter])

  const quantityFor = (lot: AvailableLot) => Math.max(1, Math.min(lot.cantidad_actual, lotQty[lot.id_lote] ?? 1))
  const setLotQuantity = (lot: AvailableLot, value: number) => {
    const next = Math.max(1, Math.min(lot.cantidad_actual, Math.trunc(value) || 1))
    setLotQty((current) => ({ ...current, [lot.id_lote]: next }))
  }

  const addItem = (lot: AvailableLot, amount: number) => {
    const quantity = Math.max(1, Math.min(lot.cantidad_actual, Math.trunc(amount) || 1))
    setItems((current) => {
      const existing = current.find((entry) => entry.lot.id_lote === lot.id_lote)
      if (existing) {
        return current.map((entry) =>
          entry.lot.id_lote === lot.id_lote
            ? { ...entry, quantity: Math.min(lot.cantidad_actual, entry.quantity + quantity) }
            : entry,
        )
      }
      return [...current, { lot, quantity }]
    })
    setLotQty((current) => ({ ...current, [lot.id_lote]: 1 }))
    setError('')
  }

  const removeItem = (idLote: number) => {
    setItems((current) => current.filter((entry) => entry.lot.id_lote !== idLote))
  }

  const setItemQuantity = (idLote: number, value: number) => {
    setItems((current) =>
      current.map((entry) =>
        entry.lot.id_lote === idLote
          ? { ...entry, quantity: Math.max(1, Math.min(entry.lot.cantidad_actual, Math.trunc(value) || 1)) }
          : entry,
      ),
    )
  }

  const handleClientCreated = (newClient: Client, message: string) => {
    setClients((prev) => [newClient, ...prev])
    setClientId(String(newClient.id_cliente))
    setPuntosCanje(0)
    setNewClientModalOpen(false)
    setClientSuccessMsg(message)
    setTimeout(() => setClientSuccessMsg(''), 6000)
  }

  const submit = async () => {
    if (!items.length) {
      setError('Agrega al menos un producto a la venta.')
      return
    }

    if (payment === 'efectivo') {
      const rec = parseFloat(montoRecibido) || 0
      if (montoRecibido.trim() === '' || rec < total) {
        setError(
          `Para compras en efectivo, debes ingresar el monto recibido del cliente (debe ser igual o mayor al total de Bs. ${total.toFixed(2)}).`,
        )
        return
      }
    }

    setSaving(true)
    setError('')
    try {
      const lineas = items.map(({ lot, quantity: amount }) => ({
        id_lote: lot.id_lote,
        cantidad: amount,
        precio_unitario: lot.precio_venta_base,
      }))
      const rec = parseFloat(montoRecibido) || 0
      const cambioVal =
        payment === 'efectivo' && rec >= total ? Math.max(0, Math.round((rec - total) * 100) / 100) : null
      const base = {
        metodo_pago: payment,
        ...(clientId ? { id_cliente: Number(clientId) } : {}),
        ...(clientId && puntosCanje ? { puntos_a_canjear: puntosCanje } : {}),
        monto_recibido: payment === 'efectivo' ? rec : null,
        cambio: cambioVal,
      }

      if (editando && venta) {
        const response = await salesApi.update(venta.id_venta, { ...base, items: lineas })
        const actualizada = response.data as { id_venta: number; total: number; puntos_ganados?: number }
        complete(`Venta #${actualizada.id_venta} actualizada. Total: Bs. ${Number(actualizada.total).toFixed(2)}.`)
      } else {
        const response = await salesApi.create({ ...base, total, items: lineas })
        const creada = response.data as { id_venta: number; total: number; puntos_ganados?: number }
        complete(
          `Venta #${creada.id_venta} registrada correctamente por Bs. ${Number(creada.total).toFixed(2)}.` +
            (payment === 'efectivo' && cambioVal !== null ? ` Cambio: Bs. ${cambioVal.toFixed(2)}.` : '') +
            (creada.puntos_ganados ? ` Se acreditaron ${creada.puntos_ganados} puntos.` : ''),
        )
      }
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, editando ? 'No se pudo actualizar la venta.' : 'No se pudo registrar la venta.'))
    } finally {
      setSaving(false)
    }
  }

  const subtotal = items.reduce((sum, entry) => sum + entry.quantity * entry.lot.precio_venta_base, 0)
  const totalUnidades = items.reduce((sum, entry) => sum + entry.quantity, 0)
  const clienteSel = clients.find((c) => String(c.id_cliente) === clientId)

  let puntosCliente = clienteSel?.puntos_fidelidad ?? 0
  if (venta && clienteSel && String(clienteSel.id_cliente) === String(venta.id_cliente ?? '')) {
    puntosCliente = Math.max(
      0,
      Math.min(1000, puntosCliente - (venta.puntos_ganados || 0) + (venta.puntos_canjeados || 0)),
    )
  }

  const tramosCanje = [100, 200, 300].filter((puntos) => puntos <= puntosCliente)
  const opcionesCanje = puntosCanje > 0 && !tramosCanje.includes(puntosCanje)
    ? [...tramosCanje, puntosCanje].sort((a, b) => a - b)
    : tramosCanje
  const descuentoPct = Math.min(Math.floor(puntosCanje / 100) * 10, 30)
  const descuentoMonto = Math.round(subtotal * descuentoPct) / 100
  const total = subtotal - descuentoMonto

  // Cálculos de efectivo y cambio
  const montoRecibidoNum = parseFloat(montoRecibido) || 0
  const cambio = payment === 'efectivo' && montoRecibidoNum >= total ? Math.max(0, Math.round((montoRecibidoNum - total) * 100) / 100) : 0
  const faltaParaTotal = payment === 'efectivo' && total > montoRecibidoNum ? Math.max(0, Math.round((total - montoRecibidoNum) * 100) / 100) : 0
  const efectivoValido = payment !== 'efectivo' || items.length === 0 || (montoRecibido.trim() !== '' && montoRecibidoNum >= total)

  // Sugerencias rápidas de billetes bolivianos
  const cashSuggestions = useMemo(() => {
    if (total <= 0) return []
    const roundTotal = Math.ceil(total)
    const options = new Set<number>()
    options.add(Math.round(total * 100) / 100)
    const bills = [10, 20, 50, 100, 200]
    bills.forEach((b) => {
      if (b >= total) options.add(b)
    })
    if (roundTotal % 10 !== 0) options.add(Math.ceil(total / 10) * 10)
    if (roundTotal % 50 !== 0 && Math.ceil(total / 50) * 50 <= 200) options.add(Math.ceil(total / 50) * 50)
    return [...options].sort((a, b) => a - b).slice(0, 5)
  }, [total])

  return (
    <>
      <Modal onClose={close} maxWidth={1060} ariaLabel={editando ? 'Editar venta' : 'Registrar venta'}>
        <ModalHeader
          icon="point_of_sale"
          title={editando ? `Editar venta #${venta?.id_venta}` : 'Registrar venta'}
          subtitle="Elige los productos desplegando sus categorías, selecciona o registra un cliente y confirma el pago."
        />

        {error && <Alert>{error}</Alert>}
        {clientSuccessMsg && (
          <div className="client-info-alert" style={{ background: '#f0fdf4', borderColor: '#bbf7d0', color: '#166534', marginBottom: 14 }}>
            <span className="material-icons">check_circle</span>
            <span>{clientSuccessMsg}</span>
          </div>
        )}

        {loading ? (
          <p className="modal-loading">Cargando productos e inventario…</p>
        ) : (
          <>
            {/* 1. SELECCIÓN DE PRODUCTOS CON CATEGORÍAS DESPLEGABLES */}
            <section className="sale-section">
              <div className="sale-section__head">
                <h3>
                  <span className="sale-step">1</span> Productos disponibles
                </h3>
                <small>{totalUnidades} unidad{totalUnidades !== 1 ? 'es' : ''} en la venta</small>
              </div>

              <div className="sale-filters">
                <div className="sale-search">
                  <span className="material-icons" aria-hidden="true">search</span>
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar producto o categoría (ej. Proteína aislada de suero)…"
                    aria-label="Buscar producto"
                  />
                </div>
                <select
                  className="filter"
                  value={categoryFilter}
                  onChange={(event) => setCategoryFilter(event.target.value)}
                  aria-label="Filtrar por categoría"
                >
                  <option value="all">Todas las categorías</option>
                  {categorias.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn" style={{ fontSize: 11, padding: '6px 10px' }} onClick={expandAllCategories} title="Desplegar todas">
                    <span className="material-icons" style={{ fontSize: 15 }}>unfold_more</span>
                    Expandir
                  </button>
                  <button type="button" className="btn" style={{ fontSize: 11, padding: '6px 10px' }} onClick={collapseAllCategories} title="Colapsar todas">
                    <span className="material-icons" style={{ fontSize: 15 }}>unfold_less</span>
                    Colapsar
                  </button>
                </div>
              </div>

              <div className="sale-picker">
                {groupedLots.length === 0 ? (
                  <div className="sale-empty">
                    <span className="material-icons" aria-hidden="true">inventory_2</span>
                    <p>No hay productos disponibles con esos filtros.</p>
                  </div>
                ) : (
                  groupedLots.map(([category, categoryLots]) => {
                    const isOpen = Boolean(openCategories[category]) || search.trim().length > 0
                    return (
                      <section key={category} className="sale-category">
                        {/* BOTÓN DESPLEGABLE DE CATEGORÍA */}
                        <button
                          type="button"
                          className="sale-category-toggle"
                          onClick={() => toggleCategory(category)}
                          aria-expanded={isOpen}
                        >
                          <div className="sale-category-toggle__info">
                            <span className="material-icons" style={{ fontSize: 18, color: '#ff6255' }}>
                              category
                            </span>
                            <h4>{category}</h4>
                            <span className="sale-category-toggle__count">
                              {categoryLots.length} producto{categoryLots.length !== 1 ? 's' : ''}
                            </span>
                          </div>
                          <span
                            className="material-icons"
                            style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}
                          >
                            expand_more
                          </span>
                        </button>

                        {/* CUADRÍCULA DE PRODUCTOS (SI ESTÁ DESPLEGADA) */}
                        {isOpen && (
                          <div className="sale-product-grid" style={{ marginBottom: 14 }}>
                            {categoryLots.map((lot) => {
                              const product = productById.get(lot.id_producto)
                              const img = resolveImageUrl(product?.url_imagen)
                              const enVenta = items.find((entry) => entry.lot.id_lote === lot.id_lote)?.quantity ?? 0
                              const agotadoEnVenta = enVenta >= lot.cantidad_actual
                              return (
                                <article key={lot.id_lote} className="sale-product-card">
                                  <div className="sale-product-card__media">
                                    {img ? (
                                      <img src={img} alt="" />
                                    ) : (
                                      <span className="material-icons" aria-hidden="true">medication</span>
                                    )}
                                  </div>
                                  <div className="sale-product-card__body">
                                    <strong title={lot.producto_nombre}>{lot.producto_nombre}</strong>
                                    <small>{category}</small>
                                    <div className="sale-product-card__meta">
                                      <b>Bs. {lot.precio_venta_base.toFixed(2)}</b>
                                      <span>{lot.cantidad_actual} disponibles</span>
                                    </div>
                                    <div className="sale-product-card__actions">
                                      <QuantityStepper
                                        size="sm"
                                        value={quantityFor(lot)}
                                        min={1}
                                        max={lot.cantidad_actual}
                                        onChange={(value) => setLotQuantity(lot, value)}
                                        ariaLabel={`Cantidad de ${lot.producto_nombre}`}
                                      />
                                      <button
                                        type="button"
                                        className="btn primary"
                                        onClick={() => addItem(lot, quantityFor(lot))}
                                        disabled={agotadoEnVenta}
                                      >
                                        <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>add</span>
                                        &nbsp;{agotadoEnVenta ? 'En la venta' : 'Agregar'}
                                      </button>
                                    </div>
                                    {enVenta > 0 && <small className="sale-product-card__added">Ya agregaste {enVenta}</small>}
                                  </div>
                                </article>
                              )
                            })}
                          </div>
                        )}
                      </section>
                    )
                  })
                )}
              </div>
            </section>

            {/* 2. PRODUCTOS AGREGADOS A LA VENTA */}
            <section className="sale-section">
              <div className="sale-section__head">
                <h3>
                  <span className="sale-step">2</span> Detalle de la venta
                </h3>
                {items.length > 0 && <small>{items.length} producto{items.length !== 1 ? 's' : ''}</small>}
              </div>

              {items.length === 0 ? (
                <div className="sale-empty sale-empty--compact">
                  <span className="material-icons" aria-hidden="true">shopping_basket</span>
                  <p>Tu venta está vacía. Despliega las categorías de arriba y agrega productos.</p>
                </div>
              ) : (
                <div className="sale-lines">
                  {items.map((entry) => (
                    <div key={entry.lot.id_lote} className="sale-line">
                      <div className="sale-line__info">
                        <strong>{entry.lot.producto_nombre}</strong>
                        <small>Bs. {entry.lot.precio_venta_base.toFixed(2)} c/u · máx. {entry.lot.cantidad_actual}</small>
                      </div>
                      <QuantityStepper
                        size="sm"
                        value={entry.quantity}
                        min={1}
                        max={entry.lot.cantidad_actual}
                        onChange={(value) => setItemQuantity(entry.lot.id_lote, value)}
                        ariaLabel={`Cantidad de ${entry.lot.producto_nombre}`}
                      />
                      <b className="sale-line__subtotal">Bs. {(entry.quantity * entry.lot.precio_venta_base).toFixed(2)}</b>
                      <button
                        type="button"
                        className="icon-btn sale-line__remove"
                        aria-label={`Quitar ${entry.lot.producto_nombre}`}
                        title="Quitar producto"
                        onClick={() => removeItem(entry.lot.id_lote)}
                      >
                        <span className="material-icons" style={{ fontSize: 17 }}>delete_outline</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. CLIENTE EN CARTAS CON BUSCADOR Y REGISTRO NUEVO */}
            <section className="sale-section">
              <div className="sale-section__head">
                <h3>
                  <span className="sale-step">3</span> Cliente y facturación
                </h3>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '5px 12px', background: '#ff6255', color: '#fff', borderColor: '#ff6255' }}
                  onClick={() => setNewClientModalOpen(true)}
                >
                  <span className="material-icons" style={{ fontSize: 16 }}>person_add</span>
                  &nbsp;+ Nuevo Cliente
                </button>
              </div>

              {/* Barra de cliente actualmente seleccionado */}
              {clienteSel ? (
                <div className="sale-selected-client-bar" style={{ marginBottom: 12 }}>
                  <div className="sale-selected-client-bar__info">
                    <span className="material-icons" style={{ color: '#ff6255', fontSize: 24 }}>check_circle</span>
                    <div>
                      <strong>{clienteSel.nombre} {clienteSel.apellido}</strong>
                      <span style={{ fontSize: 12, color: '#78716c', marginLeft: 8 }}>
                        {clienteSel.numero_documento ? `${clienteSel.tipo_documento || 'CI'}: ${clienteSel.numero_documento}` : ''}
                        {clienteSel.email ? ` · ${clienteSel.email}` : ' (Cliente casual)'}
                      </span>
                    </div>
                  </div>

                  <div className="sale-selected-client-bar__actions">
                    {puntosCliente > 0 && (
                      <span className="sale-client-card__points" style={{ fontSize: 12, padding: '3px 8px' }}>
                        ★ {puntosCliente} pts disponibles
                      </span>
                    )}
                    <button
                      type="button"
                      className="btn"
                      style={{ fontSize: 11, padding: '4px 10px' }}
                      onClick={() => { setClientId(''); setPuntosCanje(0) }}
                      title="Quitar cliente y cambiar a cliente ocasional"
                    >
                      Cambiar / Quitar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="sale-selected-client-bar" style={{ marginBottom: 12, background: '#fbf9f5', borderColor: '#e9e3d8' }}>
                  <div className="sale-selected-client-bar__info">
                    <span className="material-icons" style={{ color: '#8c857b', fontSize: 22 }}>person_outline</span>
                    <div>
                      <strong>Cliente Ocasional (Venta anónima)</strong>
                      <span style={{ fontSize: 12, color: '#78716c', marginLeft: 8 }}>
                        No acumula puntos de fidelidad. Selecciona uno abajo o registra uno nuevo.
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Controles de búsqueda y filtros de cartas de clientes */}
              <div className="sale-clients-section">
                <div className="sale-client-controls">
                  <div className="sale-client-search">
                    <span className="material-icons">search</span>
                    <input
                      type="text"
                      value={clientSearch}
                      onChange={(e) => setClientSearch(e.target.value)}
                      placeholder="Buscar cliente por nombre, CI, teléfono o email…"
                    />
                    {clientSearch && (
                      <button
                        type="button"
                        onClick={() => setClientSearch('')}
                        style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 0 }}
                      >
                        <span className="material-icons" style={{ fontSize: 16, color: '#888' }}>close</span>
                      </button>
                    )}
                  </div>

                  <div className="sale-client-filter-chips">
                    <button
                      type="button"
                      className={`sale-client-chip ${clientFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setClientFilter('all')}
                    >
                      Todos ({clients.length})
                    </button>
                    <button
                      type="button"
                      className={`sale-client-chip ${clientFilter === 'points' ? 'active' : ''}`}
                      onClick={() => setClientFilter('points')}
                    >
                      Con puntos
                    </button>
                    <button
                      type="button"
                      className={`sale-client-chip ${clientFilter === 'frequent' ? 'active' : ''}`}
                      onClick={() => setClientFilter('frequent')}
                    >
                      Con cuenta
                    </button>
                  </div>
                </div>

                {/* Cuadrícula de Cartas de Clientes */}
                <div className="sale-clients-grid">
                  {/* Tarjeta 1: Cliente casual / sin cuenta */}
                  <div
                    className={`sale-client-card sale-client-card--casual ${!clientId ? 'active' : ''}`}
                    onClick={() => { setClientId(''); setPuntosCanje(0) }}
                  >
                    <div className="sale-client-card__avatar">
                      <span className="material-icons" style={{ fontSize: 20 }}>person_off</span>
                    </div>
                    <div className="sale-client-card__content">
                      <span className="sale-client-card__name">Cliente ocasional</span>
                      <span className="sale-client-card__doc">Venta sin asociar cliente</span>
                      <div className="sale-client-card__badges">
                        <span className="sale-client-card__tag">Sin puntos</span>
                      </div>
                    </div>
                    {!clientId && <span className="material-icons sale-client-card__check">check_circle</span>}
                  </div>

                  {/* Cartas de clientes reales */}
                  {filteredClients.map((client) => {
                    const isSelected = String(client.id_cliente) === clientId
                    const initials = `${(client.nombre || '')[0] || ''}${(client.apellido || '')[0] || ''}`.toUpperCase()
                    return (
                      <div
                        key={client.id_cliente}
                        className={`sale-client-card ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          setClientId(String(client.id_cliente))
                          setPuntosCanje(0)
                        }}
                      >
                        <div className="sale-client-card__avatar">
                          {initials || <span className="material-icons" style={{ fontSize: 18 }}>person</span>}
                        </div>
                        <div className="sale-client-card__content">
                          <span className="sale-client-card__name" title={`${client.nombre} ${client.apellido}`}>
                            {client.nombre} {client.apellido}
                          </span>
                          <span className="sale-client-card__doc">
                            {client.numero_documento ? `${client.tipo_documento || 'CI'}: ${client.numero_documento}` : (client.telefono || 'Sin CI')}
                          </span>
                          <div className="sale-client-card__badges">
                            {(client.puntos_fidelidad ?? 0) > 0 ? (
                              <span className="sale-client-card__points">
                                ★ {client.puntos_fidelidad} pts
                              </span>
                            ) : (
                              <span className="sale-client-card__tag">0 pts</span>
                            )}
                            {client.email ? (
                              <span className="sale-client-card__tag" title={client.email}>Cuenta</span>
                            ) : (
                              <span className="sale-client-card__tag" style={{ background: '#fef3c7', color: '#92400e' }}>Casual</span>
                            )}
                          </div>
                        </div>
                        {isSelected && <span className="material-icons sale-client-card__check">check_circle</span>}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Opciones de Canje de Puntos si el cliente seleccionado tiene puntos */}
              {clientId && puntosCliente > 0 && (
                <div style={{ marginTop: 14 }}>
                  <label className="sale-field">
                    Canje de puntos ({puntosCliente} disponibles en su cuenta)
                    <select value={puntosCanje} onChange={(event) => setPuntosCanje(Number(event.target.value))}>
                      <option value={0}>Sin descuento de puntos</option>
                      {opcionesCanje.map((puntos) => (
                        <option key={puntos} value={puntos}>
                          Canjear {puntos} puntos → {Math.min((puntos / 100) * 10, 30)}% de descuento (-Bs. {Math.round(subtotal * Math.min((puntos / 100) * 10, 30) / 100).toFixed(2)})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              {/* Método de pago */}
              <div className="sale-field sale-field--full" style={{ marginTop: 16 }}>
                <span>Método de pago</span>
                <div className="payment-options">
                  {METODOS_PAGO.map((method) => (
                    <button
                      key={method.value}
                      type="button"
                      className={`payment-option ${payment === method.value ? 'active' : ''}`}
                      onClick={() => setPayment(method.value)}
                    >
                      <span className="material-icons" aria-hidden="true">{method.icon}</span>
                      {method.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* COBRO EN EFECTIVO: MONTO RECIBIDO Y CAMBIO */}
              {payment === 'efectivo' && (
                <div className="sale-cash-box" style={{ marginTop: 16 }}>
                  <div className="sale-cash-box__header">
                    <span className="material-icons" style={{ color: '#16a34a', fontSize: 24 }}>payments</span>
                    <div>
                      <strong>Cobro en Efectivo</strong>
                      <small style={{ display: 'block', color: '#65a30d', fontSize: 12 }}>
                        Ingresa cuánto paga el cliente para calcular su cambio exacto antes de confirmar.
                      </small>
                    </div>
                  </div>

                  <div className="sale-cash-box__body">
                    <div className="sale-cash-input-group">
                      <label className="sale-field" style={{ margin: 0, flex: 1 }}>
                        <span>¿Cuánto pagó el cliente? *</span>
                        <div className="sale-cash-input-wrap">
                          <span className="sale-cash-input-prefix">Bs.</span>
                          <input
                            type="number"
                            step="0.50"
                            min="0"
                            value={montoRecibido}
                            onChange={(e) => setMontoRecibido(e.target.value)}
                            placeholder={total > 0 ? total.toFixed(2) : '0.00'}
                            className="sale-cash-input"
                          />
                        </div>
                      </label>

                      {/* Botones de sugerencias de billetes y montos exactos */}
                      {cashSuggestions.length > 0 && (
                        <div className="sale-cash-suggestions">
                          <span style={{ fontSize: 11, color: '#78716c', fontWeight: 600 }}>Sugerencias:</span>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {cashSuggestions.map((amount) => (
                              <button
                                key={amount}
                                type="button"
                                className={`sale-cash-chip ${montoRecibidoNum === amount ? 'active' : ''}`}
                                onClick={() => setMontoRecibido(String(amount))}
                              >
                                {amount === Math.round(total * 100) / 100 ? `Exacto: Bs. ${amount.toFixed(2)}` : `Bs. ${amount.toFixed(2)}`}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Estado y resultado del cambio */}
                    {total > 0 && (
                      <div className="sale-cash-result">
                        {montoRecibido.trim() === '' ? (
                          <div className="sale-cash-status sale-cash-status--idle">
                            <span className="material-icons">info</span>
                            <span>Total a pagar: <b>Bs. {total.toFixed(2)}</b>. Ingresa con cuánto paga para calcular el cambio.</span>
                          </div>
                        ) : montoRecibidoNum < total ? (
                          <div className="sale-cash-status sale-cash-status--warning">
                            <span className="material-icons">warning_amber</span>
                            <div>
                              <span><strong>Monto insuficiente:</strong> Faltan <b>Bs. {faltaParaTotal.toFixed(2)}</b> para cubrir el total de Bs. {total.toFixed(2)}.</span>
                            </div>
                          </div>
                        ) : (
                          <div className="sale-cash-status sale-cash-status--success">
                            <div className="sale-cash-status__main">
                              <span className="material-icons">price_check</span>
                              <div>
                                <small>Cambio a entregar al cliente:</small>
                                <strong>Bs. {cambio.toFixed(2)}</strong>
                              </div>
                            </div>
                            <div className="sale-cash-status__breakdown">
                              <span>Pagó con: <b>Bs. {montoRecibidoNum.toFixed(2)}</b></span>
                              <span>·</span>
                              <span>Total: <b>Bs. {total.toFixed(2)}</b></span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* RESUMEN DE TOTALES */}
            <div className="sale-summary">
              <div className="sale-summary__row"><span>Subtotal</span><span>Bs. {subtotal.toFixed(2)}</span></div>
              {descuentoMonto > 0 && (
                <div className="sale-summary__row sale-summary__row--discount">
                  <span>Descuento por canje ({descuentoPct}%)</span>
                  <span>-Bs. {descuentoMonto.toFixed(2)}</span>
                </div>
              )}
              <div className="sale-summary__row sale-summary__row--total"><b>Total</b><b>Bs. {total.toFixed(2)}</b></div>
              {payment === 'efectivo' && montoRecibido.trim() !== '' && (
                <>
                  <div className="sale-summary__row" style={{ color: '#44403c', borderTop: '1px dashed #e2dacd', paddingTop: 8 }}>
                    <span>Efectivo recibido</span>
                    <span>Bs. {montoRecibidoNum.toFixed(2)}</span>
                  </div>
                  <div className="sale-summary__row" style={{ color: montoRecibidoNum >= total ? '#15803d' : '#dc2626', fontWeight: 700 }}>
                    <span>{montoRecibidoNum >= total ? 'Cambio a devolver' : 'Monto faltante'}</span>
                    <span>{montoRecibidoNum >= total ? `Bs. ${cambio.toFixed(2)}` : `-Bs. ${faltaParaTotal.toFixed(2)}`}</span>
                  </div>
                </>
              )}
              {editando && (
                <p className="sale-summary__note">Al guardar se actualizarán el stock y los puntos del cliente.</p>
              )}
            </div>
          </>
        )}

        <div className="button-row" style={{ marginTop: 20, justifyContent: 'flex-end', display: 'flex', gap: 10 }}>
          <button type="button" className="btn" onClick={close} disabled={saving}>Cancelar</button>
          <button
            type="button"
            className="btn primary"
            onClick={submit}
            disabled={saving || loading || items.length === 0 || !efectivoValido}
            title={!efectivoValido ? 'Ingresa un monto recibido igual o mayor al total para pago en efectivo' : undefined}
          >
            {saving ? (editando ? 'Guardando…' : 'Registrando…') : (editando ? 'Guardar cambios' : 'Confirmar venta')}
          </button>
        </div>
      </Modal>

      {/* SUB-MODAL DE REGISTRO RÁPIDO DE CLIENTE */}
      <NuevoClienteModal
        isOpen={newClientModalOpen}
        onClose={() => setNewClientModalOpen(false)}
        onClientCreated={handleClientCreated}
      />
    </>
  )
}
