import { useEffect, useMemo, useState, type FormEvent, type ChangeEvent } from 'react'
import {
  type Product,
  type Category,
  productsApi,
  categoriesApi,
  resolveImageUrl,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { AppLayout } from '../layout/AppLayout'
import { Pagination } from '../common/Pagination'
import { QueuedImage } from '../common/QueuedImage'
import { Modal, ModalHeader } from '../common/Modal'

/** Registros por página por defecto (el selector permite 20, 50 o 100). */
const PAGE_SIZE = 20

interface ProductFormState {
  codigo_sku: string
  nombre: string
  id_categoria: number | ''
  nueva_categoria?: string
  precio_venta_base: string
  puntos_por_unidad: string
  stock_total: string
  descripcion: string
  url_imagen: string
}

const INITIAL_FORM: ProductFormState = {
  codigo_sku: '',
  nombre: '',
  id_categoria: '',
  nueva_categoria: '',
  precio_venta_base: '',
  puntos_por_unidad: '5',
  stock_total: '0',
  descripcion: '',
  url_imagen: '',
}

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(PAGE_SIZE)

  // Modales
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [deletingProduct, setDeletingProduct] = useState<Product | null>(null)

  // Estado del formulario
  const [formData, setFormData] = useState<ProductFormState>(INITIAL_FORM)
  const [isCreatingCategory, setIsCreatingCategory] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Manejo de imagen local y subida al almacenamiento
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [uploadingImage, setUploadingImage] = useState(false)
  const [uploadedObjectName, setUploadedObjectName] = useState<string | null>(null)

  const loadData = async () => {
    try {
      setLoading(true)
      setError(null)
      const [prodRes, catRes] = await Promise.all([
        productsApi.list(),
        categoriesApi.list(),
      ])
      setProducts(prodRes.data)
      setCategories(catRes.data)
    } catch (err) {
      setError(getFriendlyErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Auto-limpieza del mensaje de éxito
  useEffect(() => {
    if (!successMsg) return
    const timer = setTimeout(() => setSuccessMsg(null), 4000)
    return () => clearTimeout(timer)
  }, [successMsg])

  // Manejador para selección de archivo de imagen local
  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    if (!file.type.match(/^image\/(png|jpeg|jpg|webp)$/i)) {
      setError('Por favor selecciona una imagen válida (PNG, JPG o WEBP).')
      return
    }

    if (file.size > 10 * 1024 * 1024) {
      setError('La imagen no debe superar los 10MB.')
      return
    }

    setSelectedImageFile(file)
    const localUrl = URL.createObjectURL(file)
    setImagePreviewUrl(localUrl)
    setUploadedObjectName(null)
  }

  // Generador de SKU automático sugerido
  const handleAutoSKU = () => {
    const prefix = 'BF'
    const catName = categories.find((c) => c.id_categoria === Number(formData.id_categoria))?.nombre || 'PROD'
    const cleanCat = catName.slice(0, 4).toUpperCase().replace(/[^A-Z]/g, '') || 'ITEM'
    const rand = Math.floor(1000 + Math.random() * 9000)
    setFormData((prev) => ({ ...prev, codigo_sku: `${prefix}-${cleanCat}-${rand}` }))
  }

  const openCreateModal = () => {
    setFormData(INITIAL_FORM)
    setSelectedImageFile(null)
    setImagePreviewUrl(null)
    setUploadedObjectName(null)
    setIsCreatingCategory(false)
    setShowCreateModal(true)
  }

  const openEditModal = (product: Product) => {
    setEditingProduct(product)
    setFormData({
      codigo_sku: product.codigo_sku,
      nombre: product.nombre,
      id_categoria: product.id_categoria ?? '',
      nueva_categoria: '',
      precio_venta_base: String(product.precio_venta_base),
      puntos_por_unidad: String(product.puntos_por_unidad ?? 5),
      stock_total: String(product.stock_total),
      descripcion: product.descripcion ?? '',
      url_imagen: product.url_imagen ?? '',
    })
    setSelectedImageFile(null)
    setImagePreviewUrl(product.url_imagen ? resolveImageUrl(product.url_imagen) : null)
    setUploadedObjectName(product.url_imagen)
    setIsCreatingCategory(false)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      let finalCategoryId: number | null = formData.id_categoria ? Number(formData.id_categoria) : null
      let categoryNameForStorage = 'general'

      // 1. Crear categoría nueva si fue indicada
      if (isCreatingCategory && formData.nueva_categoria?.trim()) {
        const catRes = await categoriesApi.create({ nombre: formData.nueva_categoria.trim() })
        finalCategoryId = catRes.data.id_categoria
        categoryNameForStorage = catRes.data.nombre
        await loadData()
      } else if (finalCategoryId) {
        const found = categories.find((c) => c.id_categoria === finalCategoryId)
        if (found) categoryNameForStorage = found.nombre
      }

      let finalImageUrl = formData.url_imagen || null

      // 2. Subir imagen local al almacenamiento si se seleccionó una
      if (selectedImageFile) {
        setUploadingImage(true)
        const uploadRes = await productsApi.uploadImage(
          selectedImageFile,
          formData.nombre || 'producto',
          categoryNameForStorage
        )
        finalImageUrl = uploadRes.object_name
        setUploadedObjectName(uploadRes.object_name)
      }

      // 3. Guardar en Base de Datos (Crear o Actualizar)
      if (editingProduct) {
        await productsApi.update(editingProduct.id_producto, {
          codigo_sku: formData.codigo_sku.trim(),
          nombre: formData.nombre.trim(),
          id_categoria: finalCategoryId,
          precio_venta_base: Number(formData.precio_venta_base),
          puntos_por_unidad: Number(formData.puntos_por_unidad) || 5,
          stock_total: Number(formData.stock_total),
          descripcion: formData.descripcion.trim() || null,
          url_imagen: finalImageUrl,
        })
        setSuccessMsg(`Producto "${formData.nombre}" actualizado correctamente.`)
        setEditingProduct(null)
      } else {
        await productsApi.create({
          codigo_sku: formData.codigo_sku.trim(),
          nombre: formData.nombre.trim(),
          id_categoria: finalCategoryId,
          precio_venta_base: Number(formData.precio_venta_base),
          puntos_por_unidad: Number(formData.puntos_por_unidad) || 5,
          stock_total: Number(formData.stock_total),
          descripcion: formData.descripcion.trim() || null,
          url_imagen: finalImageUrl,
        })
        setSuccessMsg(`Producto "${formData.nombre}" registrado exitosamente.`)
        setShowCreateModal(false)
      }

      await loadData()
    } catch (err) {
      setError(getFriendlyErrorMessage(err))
    } finally {
      setSubmitting(false)
      setUploadingImage(false)
    }
  }

  const handleDelete = async () => {
    if (!deletingProduct) return
    try {
      setSubmitting(true)
      await productsApi.delete(deletingProduct.id_producto)
      setSuccessMsg(`Producto "${deletingProduct.nombre}" eliminado correctamente.`)
      setDeletingProduct(null)
      await loadData()
    } catch (err) {
      setError(getFriendlyErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  // Filtrado y Métricas
  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      const matchQuery =
        !search ||
        p.nombre.toLowerCase().includes(search.toLowerCase()) ||
        p.codigo_sku.toLowerCase().includes(search.toLowerCase()) ||
        (p.categoria && p.categoria.toLowerCase().includes(search.toLowerCase()))

      const matchCat =
        categoryFilter === 'all' ||
        (categoryFilter === 'none' && !p.id_categoria) ||
        String(p.id_categoria) === categoryFilter

      return matchQuery && matchCat
    })
  }, [products, search, categoryFilter])

  const totalStock = useMemo(() => products.reduce((acc, p) => acc + (p.stock_total || 0), 0), [products])
  const productsWithImage = useMemo(() => products.filter((p) => !!p.url_imagen).length, [products])

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const visibleProducts = filteredProducts.slice((currentPage - 1) * pageSize, currentPage * pageSize)

  return (
    <AppLayout>
      <div className="page">
        {/* Cabecera Principal */}
        <section className="hero">
          <span className="eyebrow"><span className="material-icons" style={{fontSize:14,verticalAlign:'middle',marginRight:4}}>inventory_2</span> GESTIÓN DE PRODUCTOS</span>
          <h1>Catálogo & Inventario</h1>
          <p>
            Registra suplementos e insumos deportivos, adjunta imágenes y gestiona existencias en tiempo real.
          </p>

          <div className="button-row">
            <button className="btn primary" onClick={openCreateModal}>
              <span className="material-icons" style={{fontSize:16,verticalAlign:'middle',marginRight:6}}>add</span>
              Registrar Producto
            </button>
            <button className="btn outline" onClick={loadData}>
              <span className="material-icons" style={{fontSize:16,verticalAlign:'middle',marginRight:6}}>refresh</span>
              Actualizar
            </button>
          </div>
        </section>

        {/* Notificaciones */}
        {error && (
          <div className="alert-box error" style={{ margin: '18px 0', display:'flex', alignItems:'center', gap:8 }}>
            <span className="material-icons" style={{fontSize:18}}>error_outline</span> {error}
          </div>
        )}
        {successMsg && (
          <div className="alert-box success" style={{ margin: '18px 0', display:'flex', alignItems:'center', gap:8 }}>
            <span className="material-icons" style={{fontSize:18}}>check_circle_outline</span> {successMsg}
          </div>
        )}

        {/* Tarjetas de Métricas */}
        <section className="metrics" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <article className="metric">
            <span className="metric-label">TOTAL PRODUCTOS</span>
            <strong>{products.length}</strong>
            <small>Items registrados</small>
          </article>
          <article className="metric">
            <span className="metric-label">STOCK GLOBAL</span>
            <strong>{totalStock}</strong>
            <small>Unidades disponibles</small>
          </article>
          <article className="metric">
            <span className="metric-label">CATEGORÍAS ACTIVAS</span>
            <strong>{categories.length}</strong>
            <small>Tipos de suplementación</small>
          </article>
          <article className="metric">
            <span className="metric-label">CON IMAGEN</span>
            <strong>{productsWithImage}</strong>
            <small>Productos con foto</small>
          </article>
        </section>

        {/* Barra de Filtros y Búsqueda */}
        <div className="table-controls" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', margin: '24px 0 16px' }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <input
              type="text"
              placeholder="Buscar por nombre, SKU o categoría..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1px solid #d4cdc5' }}
            />
          </div>

          <div style={{ minWidth: 200 }}>
            <select
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setPage(1) }}
              style={{ width: '100%', padding: '10px 14px', borderRadius: 8, border: '1px solid #d4cdc5' }}
            >
              <option value="all">Todas las Categorías ({products.length})</option>
              {categories.map((cat) => (
                <option key={cat.id_categoria} value={String(cat.id_categoria)}>
                  {cat.nombre}
                </option>
              ))}
              <option value="none">Sin Categoría</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <button
              className={`btn ${viewMode === 'grid' ? 'primary' : 'outline'}`}
              onClick={() => setViewMode('grid')}
              style={{ padding: '8px 12px', display:'flex', alignItems:'center', gap:4 }}
              title="Vista en Cuadrícula"
            >
              <span className="material-icons" style={{fontSize:16}}>grid_view</span> Mosaico
            </button>
            <button
              className={`btn ${viewMode === 'table' ? 'primary' : 'outline'}`}
              onClick={() => setViewMode('table')}
              style={{ padding: '8px 12px', display:'flex', alignItems:'center', gap:4 }}
              title="Vista en Tabla"
            >
              <span className="material-icons" style={{fontSize:16}}>table_rows</span> Tabla
            </button>
          </div>
        </div>

        {/* Contenido: Listado */}
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#888' }}>
            <span className="material-icons" style={{ fontSize: 36 }}>hourglass_top</span>
            <p>Cargando productos...</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div style={{ padding: 48, textAlign: 'center', background: '#fff', borderRadius: 12, border: '1px dashed #ccc' }}>
            <span className="material-icons" style={{ fontSize: 40, color: '#bbb' }}>inventory_2</span>
            <h3 style={{ margin: '12px 0 6px' }}>No se encontraron productos</h3>
            <p style={{ color: '#777', fontSize: 14 }}>
              {search || categoryFilter !== 'all'
                ? 'No hay productos que coincidan con los filtros seleccionados.'
                : 'Aún no hay productos registrados. Haz clic en "Registrar Producto" para añadir uno.'}
            </p>
          </div>
        ) : viewMode === 'grid' ? (
          /* Vista en Cuadrícula (Mosaico) */
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 20,
              marginTop: 10,
            }}
          >
            {visibleProducts.map((p) => {
              const imgUrl = resolveImageUrl(p.url_imagen)
              const isOutOfStock = p.stock_total <= 0
              const isLowStock = p.stock_total > 0 && p.stock_total <= 10

              return (
                <div
                  key={p.id_producto}
                  className="card"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: 0,
                    overflow: 'hidden',
                    transition: 'transform 0.2s, box-shadow 0.2s',
                    position: 'relative',
                  }}
                >
                  {/* Contenedor de Imagen */}
                  <div
                    style={{
                      height: 180,
                      background: '#f1ede7',
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                    }}
                  >
                    <QueuedImage
                      src={imgUrl}
                      alt={p.nombre}
                      className="product-card__photo"
                      placeholder={
                        <div
                          className="img-fallback"
                          style={{
                            width: '100%',
                            height: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#a0988e',
                          }}
                        >
                          <span className="material-icons" style={{ fontSize: 38 }}>image_not_supported</span>
                          <small style={{ fontSize: 11, marginTop: 4 }}>Sin imagen</small>
                        </div>
                      }
                    />

                    {/* Badge SKU */}
                    <span
                      style={{
                        position: 'absolute',
                        top: 10,
                        left: 10,
                        background: 'rgba(0,0,0,0.7)',
                        color: '#fff',
                        fontSize: 11,
                        padding: '3px 8px',
                        borderRadius: 4,
                        fontWeight: 600,
                        letterSpacing: 0.5,
                      }}
                    >
                      {p.codigo_sku}
                    </span>

                    {/* Badge foto disponible */}
                    {p.url_imagen && (
                      <span
                        style={{
                          position: 'absolute',
                          top: 10,
                          right: 10,
                          background: '#16a34a',
                          color: '#fff',
                          fontSize: 10,
                          padding: '3px 7px',
                          borderRadius: 4,
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 2,
                        }}
                      >
                        <span className="material-icons" style={{fontSize:11}}>check</span> Foto
                      </span>
                    )}
                  </div>

                  {/* Detalles del Producto */}
                  <div style={{ padding: 18, flex: 1, display: 'flex', flexDirection: 'column' }}>
                    <span
                      style={{
                        fontSize: 11,
                        color: '#ff6255',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: 0.5,
                        marginBottom: 4,
                      }}
                    >
                      {p.categoria || 'General'}
                    </span>
                    <h3 style={{ fontSize: 16, margin: '0 0 8px', lineHeight: 1.3 }}>{p.nombre}</h3>
                    {p.descripcion && (
                      <p
                        style={{
                          fontSize: 12,
                          color: '#666',
                          margin: '0 0 12px',
                          lineHeight: 1.4,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {p.descripcion}
                      </p>
                    )}

                    <div
                      style={{
                        marginTop: 'auto',
                        paddingTop: 12,
                        borderTop: '1px solid #f0ebe4',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <small style={{ display: 'block', fontSize: 10, color: '#888' }}>PRECIO BASE</small>
                        <strong style={{ fontSize: 17, color: '#2c2724' }}>
                          Bs. {p.precio_venta_base.toFixed(2)}
                        </strong>
                        <small style={{ display: 'block', fontSize: 10, color: '#d97706', fontWeight: 600 }}>
                          +{p.puntos_por_unidad ?? 5} pts / unidad
                        </small>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <small style={{ display: 'block', fontSize: 10, color: '#888' }}>DISPONIBILIDAD</small>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '3px 8px',
                            borderRadius: 12,
                            fontSize: 11,
                            fontWeight: 700,
                            background: isOutOfStock ? '#fee2e2' : isLowStock ? '#fef3c7' : '#dcfce7',
                            color: isOutOfStock ? '#b91c1c' : isLowStock ? '#b45309' : '#15803d',
                          }}
                        >
                          {isOutOfStock ? 'Agotado' : `${p.stock_total} en stock`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Acciones */}
                  <div
                    style={{
                      background: '#faf7f3',
                      padding: '10px 18px',
                      display: 'flex',
                      justifyContent: 'flex-end',
                      gap: 8,
                      borderTop: '1px solid #efeae3',
                    }}
                  >
                    <button
                      className="btn outline"
                      style={{ padding: '6px 12px', fontSize: 12, display:'flex', alignItems:'center', gap:4 }}
                      onClick={() => openEditModal(p)}
                    >
                      <span className="material-icons" style={{fontSize:14}}>edit</span> Editar
                    </button>
                    <button
                      className="btn outline"
                      style={{ padding: '6px 12px', fontSize: 12, color: '#dc2626', borderColor: '#fca5a5', display:'flex', alignItems:'center' }}
                      onClick={() => setDeletingProduct(p)}
                    >
                      <span className="material-icons" style={{fontSize:14}}>delete_outline</span>
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          /* Vista en Tabla */
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrapper">
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f5f1eb', borderBottom: '1px solid #e5dfd7' }}>
                    <th style={{ padding: '12px 16px' }}>Imagen</th>
                    <th style={{ padding: '12px 16px' }}>SKU</th>
                    <th style={{ padding: '12px 16px' }}>Producto</th>
                    <th style={{ padding: '12px 16px' }}>Categoría / Tipo</th>
                    <th style={{ padding: '12px 16px' }}>Precio</th>
                    <th style={{ padding: '12px 16px' }}>Puntos</th>
                    <th style={{ padding: '12px 16px' }}>Stock</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleProducts.map((p) => {
                    const imgUrl = resolveImageUrl(p.url_imagen)
                    const isOutOfStock = p.stock_total <= 0
                    const isLowStock = p.stock_total > 0 && p.stock_total <= 10

                    return (
                      <tr key={p.id_producto} style={{ borderBottom: '1px solid #f0ece5' }}>
                        <td style={{ padding: '10px 16px' }}>
                          <div
                            style={{
                              width: 44,
                              height: 44,
                              borderRadius: 6,
                              background: '#eee',
                              overflow: 'hidden',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <QueuedImage
                              src={imgUrl}
                              alt={p.nombre}
                              className="product-card__photo"
                              placeholder={<span className="material-icons" style={{ fontSize: 20, color: '#bbb' }}>image_not_supported</span>}
                            />
                          </div>
                        </td>
                        <td style={{ padding: '10px 16px', fontWeight: 600 }}>{p.codigo_sku}</td>
                        <td style={{ padding: '10px 16px' }}>
                          <strong>{p.nombre}</strong>
                          {p.url_imagen && (
                            <small style={{ display: 'block', color: '#16a34a', fontSize: 10 }}>
                              Con foto
                            </small>
                          )}
                        </td>
                        <td style={{ padding: '10px 16px' }}>
                          <span
                            style={{
                              background: '#f0ece5',
                              padding: '3px 8px',
                              borderRadius: 4,
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          >
                            {p.categoria || 'Sin categoría'}
                          </span>
                        </td>
                        <td style={{ padding: '10px 16px', fontWeight: 700 }}>Bs. {p.precio_venta_base.toFixed(2)}</td>
                        <td style={{ padding: '10px 16px', color: '#d97706', fontWeight: 600 }}>+{p.puntos_por_unidad ?? 5} pts</td>
                        <td style={{ padding: '10px 16px' }}>
                          <span
                            style={{
                              padding: '3px 8px',
                              borderRadius: 12,
                              fontSize: 11,
                              fontWeight: 700,
                              background: isOutOfStock ? '#fee2e2' : isLowStock ? '#fef3c7' : '#dcfce7',
                              color: isOutOfStock ? '#b91c1c' : isLowStock ? '#b45309' : '#15803d',
                            }}
                          >
                            {p.stock_total} uds.
                          </span>
                        </td>
                        <td style={{ padding: '10px 16px', textAlign: 'right' }}>
                          <button
                            className="btn outline"
                            style={{ padding: '4px 8px', fontSize: 11, marginRight: 6, display:'flex', alignItems:'center', gap:3 }}
                            onClick={() => openEditModal(p)}
                          >
                            <span className="material-icons" style={{fontSize:13}}>edit</span> Editar
                          </button>
                          <button
                            className="btn outline"
                            style={{ padding: '4px 8px', fontSize: 11, color: '#dc2626', borderColor: '#fca5a5', display:'flex', alignItems:'center' }}
                            onClick={() => setDeletingProduct(p)}
                          >
                            <span className="material-icons" style={{fontSize:13}}>delete_outline</span>
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {!loading && filteredProducts.length > 0 && (
          <Pagination
            page={currentPage}
            pageSize={pageSize}
            total={filteredProducts.length}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
            label="productos"
          />
        )}

        {/* Modal: Crear / Editar Producto */}
        {(showCreateModal || editingProduct) && (
          <Modal
            onClose={() => (showCreateModal ? setShowCreateModal(false) : setEditingProduct(null))}
            maxWidth={640}
            ariaLabel={editingProduct ? 'Editar producto' : 'Registrar producto'}
          >
            <ModalHeader
              icon={editingProduct ? 'edit' : 'add_box'}
              title={editingProduct ? 'Editar Producto' : 'Registrar Nuevo Producto'}
              subtitle={editingProduct
                ? 'Actualiza los datos del producto.'
                : 'Registra los datos del producto.'}
            />

            <form onSubmit={handleSubmit} style={{ marginTop: 20 }}>
                {/* 1. Código SKU y Botón Generador */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'flex-end', marginBottom: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Código SKU *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej. BF-PROT-102"
                      value={formData.codigo_sku}
                      onChange={(e) => setFormData({ ...formData, codigo_sku: e.target.value.toUpperCase() })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn outline"
                    onClick={handleAutoSKU}
                    style={{ padding: '10px 14px', fontSize: 12, display:'flex', alignItems:'center', gap:4 }}
                    title="Generar código automáticamente"
                  >
                    <span className="material-icons" style={{fontSize:14}}>auto_fix_high</span> Auto SKU
                  </button>
                </div>

                {/* 2. Nombre del Producto */}
                <div style={{ marginBottom: 14 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                    Nombre del Producto *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej. Whey Protein Isolate 2kg Chocolate"
                    value={formData.nombre}
                    onChange={(e) => setFormData({ ...formData, nombre: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                  />
                </div>

                {/* 3. Categoría / Tipo */}
                <div style={{ marginBottom: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                    <label style={{ fontSize: 12, fontWeight: 700 }}>Tipo / Categoría de Suplemento *</label>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategory(!isCreatingCategory)}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: '#ff6255',
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      {isCreatingCategory ? '← Seleccionar existente' : '+ Crear nueva categoría'}
                    </button>
                  </div>

                  {isCreatingCategory ? (
                    <input
                      type="text"
                      placeholder="Ej. Proteínas Aisladas / Aminoácidos"
                      value={formData.nueva_categoria}
                      onChange={(e) => setFormData({ ...formData, nueva_categoria: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                    />
                  ) : (
                    <select
                      value={formData.id_categoria}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          id_categoria: e.target.value === '' ? '' : Number(e.target.value),
                        })
                      }
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                    >
                      <option value="">Selecciona una categoría...</option>
                      {categories.map((c) => (
                        <option key={c.id_categoria} value={c.id_categoria}>
                          {c.nombre}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* 4. Precio, Puntos y Stock */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginBottom: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Precio Venta Base (Bs.) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      placeholder="Ej. 350.00"
                      value={formData.precio_venta_base}
                      onChange={(e) => setFormData({ ...formData, precio_venta_base: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Puntos por Unidad (5-10) *
                    </label>
                    <input
                      type="number"
                      min="5"
                      max="10"
                      step="1"
                      required
                      value={formData.puntos_por_unidad}
                      onChange={(e) => setFormData({ ...formData, puntos_por_unidad: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                      title="Puntos de fidelidad que otorga cada unidad vendida (entre 5 y 10)."
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                      Stock Total Inicial
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={formData.stock_total}
                      onChange={(e) => setFormData({ ...formData, stock_total: e.target.value })}
                      style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                    />
                  </div>
                </div>

                {/* 5. Imagen del Producto */}
                <div
                  style={{
                    marginBottom: 16,
                    padding: 16,
                    background: '#fcfaf7',
                    borderRadius: 8,
                    border: '1px dashed #d5cec5',
                  }}
                >
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                    Imagen del Producto
                  </label>
                  <p style={{ fontSize: 11, color: '#777', margin: '0 0 12px' }}>
                    Selecciona una imagen (.png, .jpg, .webp) de hasta 10 MB.
                  </p>

                  <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                    {/* Previsualizador */}
                    <div
                      style={{
                        width: 84,
                        height: 84,
                        borderRadius: 8,
                        background: '#ebe5dd',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        border: '1px solid #d4cdc3',
                        flexShrink: 0,
                      }}
                    >
                      {imagePreviewUrl ? (
                        <img
                          src={imagePreviewUrl}
                          alt="Preview"
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <span className="material-icons" style={{ fontSize: 26, color: '#9c9288' }}>add_photo_alternate</span>
                      )}
                    </div>

                    <div style={{ flex: 1 }}>
                      <input
                        type="file"
                        accept="image/png, image/jpeg, image/jpg, image/webp"
                        id="product-image-input"
                        onChange={handleImageChange}
                        style={{ display: 'none' }}
                      />
                      <label
                        htmlFor="product-image-input"
                        className="btn outline"
                        style={{ display: 'inline-flex', alignItems:'center', gap:6, cursor: 'pointer', padding: '8px 14px', fontSize: 12 }}
                      >
                        <span className="material-icons" style={{fontSize:14}}>upload_file</span> Seleccionar imagen...
                      </label>

                      {selectedImageFile && (
                        <div style={{ marginTop: 6, fontSize: 11, color: '#16a34a', fontWeight: 600, display:'flex', alignItems:'center', gap:4 }}>
                          <span className="material-icons" style={{fontSize:13}}>check_circle</span>
                          {selectedImageFile.name} ({(selectedImageFile.size / 1024).toFixed(1)} KB)
                        </div>
                      )}

                      {uploadedObjectName && (
                        <div style={{ marginTop: 4, fontSize: 10, color: '#888' }}>
                          Imagen actualizada.
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 6. Descripción */}
                <div style={{ marginBottom: 20 }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 5 }}>
                    Descripción del Producto (Opcional)
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Beneficios, ingredientes principales, modo de consumo..."
                    value={formData.descripcion}
                    onChange={(e) => setFormData({ ...formData, descripcion: e.target.value })}
                    style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #ccc' }}
                  />
                </div>

                {/* Botones de acción del Modal */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button
                    type="button"
                    className="btn outline"
                    onClick={() => (showCreateModal ? setShowCreateModal(false) : setEditingProduct(null))}
                    disabled={submitting}
                  >
                    Cancelar
                  </button>
                  <button type="submit" className="btn primary" disabled={submitting}>
                    {submitting || uploadingImage
                      ? 'Guardando...'
                      : editingProduct
                      ? 'Guardar Cambios'
                      : 'Registrar Producto'}
                  </button>
                </div>
              </form>
          </Modal>
        )}

        {/* Modal: Confirmar Eliminación */}
        {deletingProduct && (
          <Modal
            onClose={() => setDeletingProduct(null)}
            maxWidth={440}
            ariaLabel="Confirmar eliminación"
          >
            <ModalHeader
              icon="delete_outline"
              title="Confirmar Eliminación"
              subtitle="Esta acción no se puede deshacer."
            />
            <p>
              ¿Estás seguro de que deseas eliminar el producto <strong>{deletingProduct.nombre}</strong> (SKU: {deletingProduct.codigo_sku})?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
              <button className="btn outline" onClick={() => setDeletingProduct(null)} disabled={submitting}>
                Cancelar
              </button>
              <button
                className="btn primary"
                style={{ background: '#dc2626', borderColor: '#dc2626' }}
                onClick={handleDelete}
                disabled={submitting}
              >
                {submitting ? 'Eliminando...' : 'Sí, Eliminar Producto'}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </AppLayout>
  )
}
