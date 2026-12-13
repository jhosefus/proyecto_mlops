import axios from 'axios'

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? 'http://localhost:8000', timeout: 8000 })
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('bolfitness_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

export type RoleId = 1 | 2 | 3 | 4
export type AuthUser = {
  id_usuario: number
  email: string
  id_rol: RoleId
  rol: string
  nombre?: string
  apellido?: string
  must_change_password?: boolean
  foto_perfil?: string | null
}

export type ObjetivoFisico =
  | 'hipertrofia'
  | 'deficit_calorico'
  | 'rendimiento_energia'
  | 'recuperacion_muscular_articular'
export type Somatotipo = 'ectomorfo' | 'mesomorfo' | 'endomorfo'
export type NivelExperiencia = 'principiante' | 'intermedio' | 'avanzado'

/** Restricciones del cliente: binarias SIEMPRE como 0/1 (estándar del backend). */
export type ClientRestrictions = {
  hipertension: number
  sensibilidad_cafeina: number
  afeccion_renal: number
  afeccion_hepatica: number
  diabetes: number
  restriccion_azucar: number
  intolerancia_lactosa: number
  celiaquia: number
  vegano: number
  vegetariano: number
  objetivo: ObjetivoFisico | null
  imc: number | null
  somatotipo: Somatotipo | null
  nivel_experiencia: NivelExperiencia | null
}

export type Client = {
  id_cliente: number
  id_persona: number
  id_usuario?: number
  nombre: string
  apellido: string
  email?: string
  fecha_nacimiento?: string
  telefono?: string
  telefono_secundario?: string
  direccion?: string
  ciudad?: string
  tipo_documento?: string
  numero_documento?: string
  complemento?: string
  puntos_fidelidad: number
  estado: boolean
  creado_en?: string
  ultimo_login?: string
  foto_perfil?: string | null
} & Partial<ClientRestrictions>

export type RecommendedProduct = {
  id_producto: number
  nombre: string
  url_imagen: string | null
  precio: number
  puntos_por_unidad: number
  avg_rating: number
  id_categoria: number
  categoria: string
  categoria_tecnica: string
  /** Opcional: el backend puede incluir una descripción corta en el futuro. */
  descripcion?: string | null
}

export type CartRecommendation = {
  categoria: string | null
  categoria_nombre: string | null
  fuente: 'modelo' | 'fallback_objetivo' | 'fallback_seguridad' | 'sin_recomendacion'
  prediccion_modelo: string | null
  modelo: { disponible: boolean; entrenado_en: string | null; version: string | null; accuracy: number | null }
  restricciones_aplicadas: string[]
  advertencias: string[]
  productos: RecommendedProduct[]
}

/** Reporte por etiqueta tal como lo guarda metadata.json (sklearn classification_report). */
export type ModelClassReport = Record<
  string,
  { precision: number; recall: number; 'f1-score': number; support: number }
>

export type ModelDevStatus = {
  disponible: boolean
  version: string | null
  entrenado_en: string | null
  directorio_artefactos: string
  artefactos: { nombre: string; existe: boolean; bytes: number | null; modificado_en: string | null }[]
  filas: number | null
  distribucion_clases: Record<string, number> | null
  desequilibrio: number | null
  hiperparametros: {
    max_depth?: number | string
    criterion?: string
    min_samples_leaf?: number
    min_samples_split?: number
    ccp_alpha?: number
    class_weight?: string | null
  } | null
  metricas: {
    accuracy: number | null
    precision_weighted: number | null
    recall_weighted: number | null
    f1_weighted: number | null
    f1_macro: number | null
    cv_f1_weighted: number | null
    reporte_por_clase: ModelClassReport | null
    matriz_confusion: { labels: string[]; matrix: number[][] } | null
  } | null
  split: { random_state: number; test_size: number; stratify: boolean; train_rows: number; test_rows: number } | null
  defaults: Record<string, number> | null
  features: string[]
  labels: Record<string, { nombre: string; categoria: string }>
  dataset: {
    origen: string | null
    ruta_absoluta: string | null
    sha256_entrenamiento: string | null
    filas_entrenamiento: number | null
    distribucion_clases: Record<string, number> | null
    desequilibrio: number | null
    limpieza: {
      filas_antes: number | null
      filas_despues: number | null
      duplicados_eliminados: number | null
      etiquetas_invalidas_descartadas: number | null
      rangos_invalidos_corregidos: number | null
      nulos_por_columna: Record<string, number> | null
      imputacion: Record<string, number> | null
    }
    en_disco: {
      origen: string | null
      existe: boolean
      bytes: number | null
      modificado_en: string | null
      sha256_actual: string | null
      filas_actuales: number | null
      coincide_con_entrenamiento: boolean | null
    }
  } | null
  finetuning: { disponible: boolean; pendientes: number; clave: string; muestras: string[]; error?: string } | null
  /** Reentrenamientos lanzados desde el panel, el más reciente primero. */
  entrenamientos: Entrenamiento[]
}

/** Un reentrenamiento en curso o terminado. `progreso` avanza por fases. */
export type Entrenamiento = {
  id: string
  dataset: string
  estado: 'pendiente' | 'ejecutando' | 'completado' | 'error'
  fase: string
  progreso: number
  mensaje: string
  iniciada_en: string | null
  terminada_en: string | null
  error: string | null
  resultado: {
    accuracy: number
    f1_weighted: number
    profundidad: number
    hojas: number
    mejores_parametros: Record<string, unknown>
    importancia_top5: { feature: string; importancia: number }[]
    filas_entrenadas: number
  } | null
  eventos: { en: string; fase: string; progreso: number; mensaje: string }[]
}

/** Resultado de validar y guardar un CSV subido desde el panel. */
export type DatasetSubido = {
  archivo: string
  ruta_relativa: string
  bytes: number
  sha256: string
  subido_en: string | null
  validacion: {
    filas: number
    filas_utiles: number
    filas_invalidas: number
    etiquetas: Record<string, number>
    columnas: string[]
  }
  entrenable: boolean
  minimo_filas: number
}

export type DatasetPreview = {
  filas_originales: number
  opiniones_clientes_incluidas?: number
  filas_utilizables: number
  filas_descartadas: number
  duplicados_eliminados: number
  etiquetas_invalidas: number
  distribucion_clases: Record<string, number>
  clases_nuevas: string[]
  clases_sin_datos: string[]
  desbalance_actual: number | null
  desbalance_nuevo: number
  modelo_actual: { accuracy: number | null; f1_weighted: number | null; filas: number | null } | null
  candidato: { accuracy: number; f1_weighted: number; filas: number }
  delta_f1_weighted: number | null
  utilidad_estimada: 'mejora' | 'similar' | 'baja' | 'sin_referencia'
  nota: string
}

export type ModelRuntimeObservation = {
  registrado_en: string
  cliente_ref: string
  features: Record<string, number>
  campos_sin_dato: string[]
  calidad_entrada: 'completa' | 'parcial'
  prediccion_cart: string | null
  categoria_final: string | null
  fuente_final: string
  cart_ejecutado: boolean
  cart_aplicado: boolean
  confianza_hoja: number | null
  modelo_version: string | null
  productos_disponibles: number
  restricciones_aplicadas: number
  utilidad_tecnica: string
  duracion_ms: number
}

export const authApi = {
  login: (email: string, password: string) => api.post('/system/auth/login', { email, password }),
  validateMfa: (email: string, code: string) => api.post('/system/auth/mfa/validate', { email, code }),
  changeFirstPassword: (new_password: string) => api.post('/system/auth/change-first-password', { new_password }),
  register: (data: unknown) => api.post('/system/auth/register', data),
  setupStatus: () => api.get<{ has_users: boolean }>('/system/auth/setup-status'),
  bootstrapAdmin: (data: unknown) => api.post('/system/auth/bootstrap-admin', data),
}

export const usersApi = {
  list: (includeInactive = false) => api.get('/system/users', { params: { include_inactive: includeInactive } }),
  create: (data: unknown) => api.post('/system/users', data),
  update: (id: number, data: unknown) => api.patch(`/system/users/${id}`, data),
  deactivate: (id: number) => api.delete(`/system/users/${id}`),
}

export const clientsApi = {
  list: (includeInactive = false, query = '') =>
    api.get<Client[]>('/system/clients', { params: { include_inactive: includeInactive, query } }),
  get: (id: number) => api.get<Client>(`/system/clients/${id}`),
  create: (data: unknown) => api.post('/system/clients', data),
  update: (id: number, data: unknown) => api.patch(`/system/clients/${id}`, data),
  deactivate: (id: number) => api.delete(`/system/clients/${id}`),
  uploadPhoto: async (id: number, file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const res = await api.post<{ object_name: string }>(`/system/clients/${id}/profile-photo`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return res.data
  },
}

/** Ficha completa del usuario autenticado (GET /system/me). */
export type MyProfile = {
  id_usuario: number
  id_rol: RoleId
  rol: string
  email: string
  estado: boolean
  ultimo_login?: string | null
  creado_en?: string | null
  id_persona: number
  nombre: string
  apellido: string
  fecha_nacimiento?: string | null
  telefono?: string | null
  telefono_secundario?: string | null
  direccion?: string | null
  ciudad?: string | null
  foto_perfil?: string | null
  tipo_documento?: string | null
  numero_documento?: string | null
  complemento?: string | null
  id_cliente?: number | null
  puntos_fidelidad?: number | null
  id_empleado?: number | null
  cargo?: string | null
  salario?: number | null
} & Partial<ClientRestrictions>

export const profileApi = {
  get: () => api.get<MyProfile>('/system/me'),
  update: (data: Record<string, unknown>) => api.patch<MyProfile>('/system/me', data),
  changePassword: (current_password: string, new_password: string) =>
    api.post('/system/me/password', { current_password, new_password }),
  uploadPhoto: async (file: File) => {
    const formData = new FormData()
    formData.append('file', file)
    const res = await api.post<{ object_name: string }>('/system/me/profile-photo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return res.data
  },
}

export type Category = {
  id_categoria: number
  nombre: string
  descripcion?: string | null
}

export type Product = {
  id_producto: number
  id_categoria: number | null
  codigo_sku: string
  nombre: string
  descripcion: string | null
  precio_venta_base: number
  puntos_por_unidad: number
  stock_total: number
  url_imagen: string | null
  categoria?: string | null
}

export type ProductCreatePayload = {
  id_categoria?: number | null
  codigo_sku: string
  nombre: string
  descripcion?: string | null
  precio_venta_base: number
  puntos_por_unidad?: number
  stock_total?: number
  url_imagen?: string | null
}

export type ProductUpdatePayload = Partial<ProductCreatePayload>

export const BASE_API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export function resolveImageUrl(url: string | null | undefined): string | null {
  if (!url) return null
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url
  }
  const cleanPath = url.startsWith('/') ? url.slice(1) : url
  return `${BASE_API_URL}/system/storage/${cleanPath}`
}

export const productsApi = {
  list: () => api.get<Product[]>('/system/products'),
  get: (id: number) => api.get<Product>(`/system/products/${id}`),
  create: (data: ProductCreatePayload) => api.post<Product>('/system/products', data),
  update: (id: number, data: ProductUpdatePayload) => api.patch<Product>(`/system/products/${id}`, data),
  delete: (id: number) => api.delete<{ status: string; message: string }>(`/system/products/${id}`),
  uploadImage: async (file: File, name: string, tipo: string) => {
    const formData = new FormData()
    formData.append('file', file)
    const encodedName = encodeURIComponent(name || 'producto')
    const encodedRole = encodeURIComponent(tipo || 'general')
    const response = await api.post<{ object_name: string }>(
      `/system/storage/images/products?name=${encodedName}&role=${encodedRole}`,
      formData
    )
    return response.data
  },
}

export type AvailableLot = {
  id_lote: number
  id_producto: number
  producto_nombre: string
  cantidad_actual: number
  fecha_vencimiento: string
  precio_venta_base: number
}

export const inventoryApi = {
  availableLots: () => api.get<AvailableLot[]>('/system/inventory/lots-available'),
}

export const categoriesApi = {
  list: () => api.get<Category[]>('/system/categories'),
  create: (data: { nombre: string; descripcion?: string }) => api.post<Category>('/system/categories', data),
}

export const recommendationsApi = {
  // El portal conoce el id_usuario del token; el backend resuelve el id_cliente.
  forMe: () => api.get<CartRecommendation>('/recommendations/for-me'),
  forClient: (clientId: number) => api.get<CartRecommendation>(`/recommendations/for-client/${clientId}`),
  feedback: (id_producto: number, util: boolean) =>
    api.post<{ respuesta: 'si' | 'no'; incluida_para_reentrenamiento: boolean }>(
      '/recommendations/feedback', { id_producto, util },
    ),
}

/** Herramientas del panel /dev/inittest. Sólo existen con APP_ENV=development. */
export const devModelApi = {
  status: () => api.get<ModelDevStatus>('/recommendations/model-status'),
  runtime: () => api.get<{ eventos: ModelRuntimeObservation[]; retencion: string; actualizado_en: string }>(
    '/recommendations/model-runtime', { params: { limit: 4 }, timeout: 10000 },
  ),
  uploadDataset: (file: File) => {
    const form = new FormData()
    form.append('file', file)
    return api.post<DatasetSubido>('/recommendations/finetuning/dataset', form)
  },
  previewDataset: (ruta: string) => api.post<DatasetPreview>(
    '/recommendations/finetuning/previsualizar', { ruta }, { timeout: 180000 },
  ),
  retrain: (ruta: string) => api.post<Entrenamiento>('/recommendations/finetuning/reentrenar', { ruta }),
  jobs: () => api.get<{ trabajos: Entrenamiento[] }>('/recommendations/entrenamientos'),
  invalidateCache: () => api.post('/recommendations/retrain'),
}

export type ReservaEstado = 'pendiente' | 'aprobada' | 'retirada' | 'cancelada' | 'vencida'

/** Línea de una reserva (un producto del carrito). */
export type ReservaItem = {
  id_producto: number
  producto_nombre?: string
  cantidad: number
  precio_unitario?: number
  url_imagen?: string | null
}

/** Reserva por carrito: un único código con uno o más productos. */
export type Reserva = {
  id_reserva: number
  id_cliente: number
  id_empleado?: number | null
  codigo_reserva: string
  estado: ReservaEstado
  fecha_solicitud: string
  fecha_aprobacion?: string | null
  fecha_expiracion?: string | null
  cliente?: string
  total_unidades?: number
  items: ReservaItem[]
}

export type ReservaCreatePayload = {
  product_id: number
  quantity: number
}

export type ReservaCartPayload = {
  items: Array<{ product_id: number; cantidad: number }>
}

export type ReservaConfirmPayload = {
  codigo_reserva: string
}

/** Datos que registra el empleado al retirar una reserva (cobro de la venta). */
export type ReservaRetiroPayload = {
  codigo_reserva: string
  metodo_pago: string
  monto_recibido?: number | null
  cambio?: number | null
  /** Cantidades entregadas; si se omite se cobra todo lo reservado. */
  items?: Array<{ product_id: number; cantidad: number }>
}

/** Venta generada al retirar una reserva (retorno de `POST /reservas/retirada`). */
export type ReservaVenta = {
  id_venta: number
  codigo_unico: string
  metodo_pago: string
  subtotal: number
  total: number
  monto_recibido?: number | null
  cambio?: number | null
  puntos_ganados: number
  puntos_fidelidad: number
  items: Array<{ nombre: string; cantidad: number; precio_unitario: number; subtotal: number }>
}

export type SaleHistoryItem = {
  id_venta: number
  id_cliente?: number | null
  fecha_venta: string
  total: number
  subtotal?: number
  descuento_porcentaje?: number
  descuento_monto?: number
  puntos_canjeados?: number
  metodo_pago: string
  puntos_ganados: number
  /** Efectivo recibido y cambio entregado (nulos si no aplica). */
  monto_recibido?: number | null
  cambio?: number | null
  cliente?: string
  vendedor?: string
  /** Código del comprobante (BOL-YYYYMMDD-XXX-id). */
  codigo_unico?: string | null
  items?: Array<{
    id_lote: number
    nombre: string
    cantidad: number
    precio_unitario: number
    subtotal: number
  }>
}

export const reservasApi = {
  // Cliente: crear reserva de un solo producto (atajo del botón «Reservar»)
  create: (payload: ReservaCreatePayload) => api.post<{ mensaje: string; reserva: Reserva }>('/reservas', null, { params: payload }),
  // Cliente: confirmar el carrito completo (un único código de reserva)
  createCart: (payload: ReservaCartPayload) => api.post<{ mensaje: string; reserva: Reserva }>('/reservas/carrito', payload),
  // Cliente: ver mis reservas
  myReservas: () => api.get<Reserva[]>('/reservas/cliente/reservas'),
  // Empleado (cajas/admin): todas las reservas (pendientes, aprobadas e historial)
  pending: () => api.get<Reserva[]>('/reservas/empleado/reservas'),
  // Admin: ver todas las reservas
  all: () => api.get<Reserva[]>('/reservas/admin/reservas-totales'),
  // Confirmar reserva (aprobada, 24 horas para retirar)
  confirm: (payload: ReservaConfirmPayload) => api.post('/reservas/confirm', null, { params: payload }),
  // Marcar una reserva aprobada como retirada: registra la venta con su cobro
  pickup: (payload: ReservaRetiroPayload) =>
    api.post<{ mensaje: string; reserva: Reserva & { venta?: ReservaVenta } }>('/reservas/retirada', payload),
}

export type SaleCreatePayload = {
  id_cliente?: number
  id_empleado?: number
  fecha_venta?: string
  total: number
  metodo_pago: string
  puntos_ganados?: number
  /** 0, 100, 200 o 300 puntos canjeados por 0/10/20/30% de descuento. */
  puntos_a_canjear?: number
  monto_recibido?: number | null
  cambio?: number | null
  items: Array<{
    id_lote: number
    cantidad: number
    precio_unitario: number
  }>
}

/** Edición de una venta (admin). El backend recalcula subtotal, descuento y total. */
export type SaleUpdatePayload = {
  id_cliente?: number
  metodo_pago: string
  /** 0, 100, 200 o 300 puntos canjeados por 0/10/20/30% de descuento. */
  puntos_a_canjear?: number
  monto_recibido?: number | null
  cambio?: number | null
  items: Array<{
    id_lote: number
    cantidad: number
    precio_unitario: number
  }>
}

/** Estado de fidelidad del cliente (GET /system/cliente/puntos). */
export type LoyaltyTramo = { puntos: number; porcentaje: number }
export type LoyaltySummary = {
  puntos_fidelidad: number
  max_puntos: number
  descuento_disponible: number
  tramos_disponibles: LoyaltyTramo[]
  siguiente_tramo: (LoyaltyTramo & { puntos_faltantes: number }) | null
}

export const loyaltyApi = {
  myPoints: () => api.get<LoyaltySummary>('/system/cliente/puntos'),
}

export const salesApi = {
  // Cliente: mis compras
  myPurchases: () => api.get<SaleHistoryItem[]>('/system/cliente/compras'),
  // Empleado (cajas/admin): mis ventas
  mySales: () => api.get<SaleHistoryItem[]>('/system/empleado/ventas'),
  // Admin: todas las ventas
  allSales: () => api.get<SaleHistoryItem[]>('/system/admin/ventas-generales'),
  // Crear venta (cajas/admin)
  create: (payload: SaleCreatePayload) => api.post('/system/sales', payload),
  // Editar venta (admin)
  update: (idVenta: number, payload: SaleUpdatePayload) =>
    api.put(`/system/sales/${idVenta}`, payload),
  // Validar un comprobante por su código único
  validate: (codigo: string) =>
    api.get<{ valido: boolean; venta: SaleHistoryItem }>(`/system/sales/validate/${encodeURIComponent(codigo.trim())}`),
}

export type Employee = {
  id_empleado: number
  id_usuario: number
  nombre: string
  apellido: string
  cargo: string
  salario: number
  email: string
  documento?: {
    id_documento: number
    tipo_documento: string
    numero_documento: string
    complemento: string | null
  } | null
}

export type Notification = {
  tipo: string
  titulo: string
  mensaje: string
  severidad: 'critica' | 'advertencia' | 'info'
  accion: string
  datos: Record<string, unknown>
}

export type StockAlert = {
  id_producto: number
  producto: string
  categoria: string | null
  stock_actual: number
  vence_en: string | null
  dias_para_vencer: number | null
  tipo_alerta: string[]
  severidad: 'critica' | 'advertencia'
}

export type ProductStockDetail = {
  id_producto: number
  stock_vendible_total: number
  lotes_activos: number
  proximo_vencimiento: string | null
  detalle_lotes: Array<{ id_lote: number; cantidad: number; vence: string }>
}

export type DashboardCharts = {
  ventas_7d: Array<{ fecha: string; ventas: number; ingresos: number }>
  top_productos: Array<{ nombre: string; unidades: number; ingresos: number }>
  metodos_pago: Array<{ metodo_pago: string; cantidad: number; total: number }>
  stock_por_categoria: Array<{ categoria: string; stock_vendible: number }>
}

export type MonthlyReport = {
  desde: string
  hasta: string
  meses: Array<{ mes: string; ventas: number; ingresos: number; clientes: number }>
  productos_top: Array<{ nombre: string; unidades: number; ingresos: number }>
}

export type ReportPeriods = { meses: string[]; anios: number[] }

export const employeesApi = {
  list: () => api.get<Employee[]>('/system/employees'),
  create: (data: unknown) => api.post('/system/employees', data),
  createWithDocument: (formData: FormData) =>
    api.post('/system/employees/with-document', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  uploadDocument: (employeeId: number, formData: FormData) =>
    api.post(`/system/employees/${employeeId}/document`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  getDocument: (employeeId: number) => api.get<Employee['documento']>(`/system/employees/${employeeId}/document`),
}

export const notificationsApi = {
  get: () => api.get<{ notifications: Notification[] }>('/system/notifications'),
  lowStockAlerts: () => api.get<{ alerts: StockAlert[] }>('/system/alerts/low-stock'),
  productStockDetail: (productId: number) => api.get<ProductStockDetail>(`/system/alerts/product/${productId}`),
}

export const dashboardApi = {
  get: () => api.get<any>('/system/dashboard'),
  charts: () => api.get<DashboardCharts>('/system/dashboard/charts'),
  reportPeriods: () => api.get<ReportPeriods>('/system/admin/reportes/periodos'),
  monthlyReport: (desde: string, hasta: string) =>
    api.get<MonthlyReport>('/system/admin/reportes/mensuales', { params: { desde, hasta }, timeout: 30000 }),
}

export default api
