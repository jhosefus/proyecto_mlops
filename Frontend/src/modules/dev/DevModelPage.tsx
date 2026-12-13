/**
 * /dev/inittest — Panel de desarrollo del modelo CART de recomendaciones.
 *
 * Muestra el avance del modelo mientras se entrena: qué datos está usando ahora,
 * qué tan bien rindió, y qué conocimiento queda pendiente de fine-tuning.
 *
 * Sólo desarrollo: la ruta se elimina del build de producción (import.meta.env.DEV)
 * y el backend responde 404 salvo APP_ENV=development.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  devModelApi,
  type DatasetSubido,
  type DatasetPreview,
  type Entrenamiento,
  type ModelRuntimeObservation,
  type ModelDevStatus,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { navigate } from '../navigation'
import { AppLayout } from '../layout/AppLayout'

const ACCENT = '#ff6255'
const BG = '#f7f5f1'
const CARD = '#ffffff'
const BORDER = '#e8e1d8'
const TEXT = '#292524'
const MUTED = '#706b66'
const OK = '#22c55e'
const WARN = '#f59e0b'
const BAD = '#ef4444'

const PORCENTAJE = (v: number) => `${(v * 100).toFixed(1)}%`

function utilidadRuntime(value: string) {
  const opciones: Record<string, { label: string; color: string; bg: string }> = {
    modelo_aplicado_con_stock: { label: 'CART aplicado · stock disponible', color: '#15803d', bg: '#f0fdf4' },
    modelo_aplicado_sin_stock: { label: 'CART aplicado · sin stock', color: '#b45309', bg: '#fffbeb' },
    prediccion_reemplazada_por_reglas: { label: 'Reglas de seguridad priorizaron otra categoría', color: '#b45309', bg: '#fffbeb' },
    sin_modelo_utilizable: { label: 'Sin CART · se usó respaldo', color: '#b91c1c', bg: '#fef2f2' },
  }
  return opciones[value] ?? { label: value || 'Estado desconocido', color: '#57534e', bg: '#f5f1eb' }
}

function etiquetaFeature(value: string) {
  const etiquetas: Record<string, string> = {
    hipertension: 'Hipertensión', sensibilidad_cafeina: 'Sensibilidad a cafeína',
    afeccion_renal: 'Afección renal', afeccion_hepatica: 'Afección hepática',
    diabetes: 'Diabetes', restriccion_azucar: 'Restricción de azúcar',
    intolerancia_lactosa: 'Intolerancia a lactosa', celiaquia: 'Celíaco',
    vegano: 'Vegano', vegetariano: 'Vegetariano', imc: 'IMC', edad: 'Edad',
    objetivo: 'Objetivo', somatotipo: 'Somatotipo', nivel_experiencia: 'Experiencia',
  }
  const [group, option] = value.split('=')
  const title = etiquetas[group ?? value] ?? (group ?? value).replaceAll('_', ' ')
  return option ? `${title} · ${option.replaceAll('_', ' ')}` : title
}

function fecha(iso?: string | null) {
  return iso ? new Date(iso).toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/La_Paz' }) : '—'
}

function bytes(n?: number | null) {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

/** Atajo para <span className="material-icons"> con el tamaño habitual. */
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <span className="material-icons" style={{ fontSize: size, verticalAlign: 'middle' }}>
      {name}
    </span>
  )
}

function StatCard({
  label, value, sub, color,
}: { label: string; value: string | number; sub?: string; color?: string }) {
  return (
    <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 12, padding: '18px 20px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, textTransform: 'uppercase' }}>
        {label}
      </div>
      <div style={{ fontSize: 26, fontWeight: 800, color: color ?? ACCENT, lineHeight: 1.25, marginTop: 4 }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

function Section({ title, icon, children }: { title: string; icon: string; children: React.ReactNode }) {
  return (
    <section style={{ marginBottom: 30 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, paddingBottom: 9, borderBottom: `1px solid ${BORDER}` }}>
        <Icon name={icon} size={20} />
        <span style={{ color: ACCENT, display: 'flex' }} />
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: TEXT }}>{title}</h2>
      </div>
      {children}
    </section>
  )
}

function Panel({ children }: { children: React.ReactNode }) {
  return <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 12, padding: 18, boxShadow: '0 5px 18px rgba(41, 37, 36, 0.035)' }}>{children}</div>
}

/** Fila etiqueta/valor para los bloques de metadatos. */
function Row({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '5px 0', borderBottom: `1px solid ${BORDER}33`, fontSize: 12 }}>
      <span style={{ color: MUTED, flexShrink: 0 }}>{k}</span>
      <span style={{ color: TEXT, textAlign: 'right', wordBreak: 'break-all', fontFamily: mono ? 'monospace' : undefined }}>
        {v}
      </span>
    </div>
  )
}

function Gauge({ value, label }: { value: number; label: string }) {
  const pct = Math.round(value * 100)
  const color = pct >= 80 ? OK : pct >= 60 ? WARN : BAD
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <div style={{ textAlign: 'center' }}>
      <svg width={84} height={84} viewBox="0 0 84 84">
        <circle cx={42} cy={42} r={r} fill="none" stroke={BORDER} strokeWidth={7} />
        <circle
          cx={42} cy={42} r={r} fill="none" stroke={color} strokeWidth={7}
          strokeDasharray={c} strokeDashoffset={c * (1 - value)} strokeLinecap="round"
          transform="rotate(-90 42 42)"
        />
        <text x={42} y={47} textAnchor="middle" fill={color} fontSize={14} fontWeight={700}>
          {pct}%
        </text>
      </svg>
      <div style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>{label}</div>
    </div>
  )
}

function Barras({ data, color = ACCENT }: { data: Record<string, number>; color?: string }) {
  const max = Math.max(...Object.values(data), 1)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {Object.entries(data).map(([k, v]) => (
        <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 11, color: MUTED, width: 28, flexShrink: 0 }}>{k}</span>
          <div style={{ flex: 1, background: BORDER, borderRadius: 4, height: 9, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${(v / max) * 100}%`, background: color, borderRadius: 4 }} />
          </div>
          <span style={{ fontSize: 11, color: TEXT, width: 34, textAlign: 'right' }}>{v}</span>
        </div>
      ))}
    </div>
  )
}

/** Estados en los que el backend sigue ocupada: hay que seguir consultando. */
const EN_CURSO = new Set(['pendiente', 'ejecutando'])
const COLOR_ESTADO: Record<Entrenamiento['estado'], string> = {
  pendiente: MUTED,
  ejecutando: WARN,
  completado: OK,
  error: BAD,
}

export function DevModelPage() {
  const [data, setData] = useState<ModelDevStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [trabajando, setTrabajando] = useState(false)

  const [subido, setSubido] = useState<DatasetSubido | null>(null)
  const [analisis, setAnalisis] = useState<DatasetPreview | null>(null)
  const [analizando, setAnalizando] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [errorSubida, setErrorSubida] = useState('')
  const [entrenamientos, setEntrenamientos] = useState<Entrenamiento[]>([])
  const [runtimeEvents, setRuntimeEvents] = useState<ModelRuntimeObservation[]>([])
  const [runtimeUpdated, setRuntimeUpdated] = useState<string | null>(null)
  const [runtimeError, setRuntimeError] = useState('')
  const inputArchivo = useRef<HTMLInputElement>(null)

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await devModelApi.status()
      setData(res.data)
      // El panel también muestra el historial de entrenamiento.
      setEntrenamientos(res.data.entrenamientos ?? [])
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo leer el estado del modelo.'))
    } finally {
      setLoading(false)
    }
  }, [])

  const cargarRuntime = useCallback(async () => {
    try {
      const res = await devModelApi.runtime()
      setRuntimeEvents((res.data.eventos ?? []).slice(0, 4))
      setRuntimeUpdated(res.data.actualizado_en)
      setRuntimeError('')
    } catch (err) {
      setRuntimeError(getFriendlyErrorMessage(err, 'No se pudo leer el monitor del modelo.'))
    }
  }, [])

  const invalidarCache = useCallback(async () => {
    setTrabajando(true)
    setAviso('')
    try {
      await devModelApi.invalidateCache()
      setAviso('Caché de recomendaciones invalidada. La próxima visita recalcula.')
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo invalidar la caché.'))
    } finally {
      setTrabajando(false)
    }
  }, [])

  /** Sube el CSV elegido y lo deja listo para entrenar. */
  const subirArchivo = useCallback(async (archivo: File) => {
    setSubiendo(true)
    setErrorSubida('')
    setSubido(null)
    setAnalisis(null)
    try {
      setSubido((await devModelApi.uploadDataset(archivo)).data)
    } catch (err) {
      setErrorSubida(getFriendlyErrorMessage(err, 'No se pudo leer el archivo.'))
    } finally {
      setSubiendo(false)
    }
  }, [])

  const analizarDataset = useCallback(async () => {
    if (!subido) return
    setAnalizando(true)
    setAnalisis(null)
    setErrorSubida('')
    try {
      setAnalisis((await devModelApi.previewDataset(subido.ruta_relativa)).data)
    } catch (err) {
      setErrorSubida(getFriendlyErrorMessage(err, 'No se pudo evaluar el impacto del CSV.'))
    } finally {
      setAnalizando(false)
    }
  }, [subido])

  const reentrenar = useCallback(async () => {
    if (!subido || !analisis) return
    setAviso('')
    setError('')
    try {
      const trabajo = (await devModelApi.retrain(subido.ruta_relativa)).data
      // Entra en la lista ya: el polling la irá actualizando.
      setEntrenamientos((prev) => [trabajo, ...prev.filter((t) => t.id !== trabajo.id)])
      setAviso('Reentrenamiento lanzado. El progreso se actualiza solo.')
    } catch (err) {
      setError(getFriendlyErrorMessage(err, 'No se pudo lanzar el entrenamiento.'))
    }
  }, [subido, analisis])

  useEffect(() => { void cargar() }, [cargar])
  useEffect(() => {
    void cargarRuntime()
    const id = window.setInterval(() => void cargarRuntime(), 3000)
    return () => window.clearInterval(id)
  }, [cargarRuntime])
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(''), 5000)
    return () => clearTimeout(t)
  }, [aviso])

  // Tiempo real: mientras haya algún entrenamiento en curso, se consulta cada 1.5 s.
  // Sólo se detiene cuando todos terminan, para no gastar requests en reposo.
  const enCurso = entrenamientos.some((t) => EN_CURSO.has(t.estado))
  useEffect(() => {
    if (!enCurso) return
    const poll = setInterval(() => {
      devModelApi
        .jobs()
        .then((res) => setEntrenamientos(res.data.trabajos))
        .catch(() => { /* un fallo puntual no debe cortar el seguimiento */ })
    }, 1500)
    return () => clearInterval(poll)
  }, [enCurso])

  // Al terminar el último trabajo, el modelo cambió: se recarga el panel entero.
  const terminóAlgo = useRef(false)
  useEffect(() => {
    if (enCurso) {
      terminóAlgo.current = false
      return
    }
    if (entrenamientos.length === 0) return
    if (terminóAlgo.current) return
    const ultimo = entrenamientos[0]
    if (ultimo?.estado === 'completado') {
      terminóAlgo.current = true
      void cargar()
    }
  }, [enCurso, entrenamientos, cargar])

  const m = data?.metricas
  const ds = data?.dataset
  const disco = ds?.en_disco
  const deriva = disco?.coincide_con_entrenamiento === false
  const cartAplicadoCount = runtimeEvents.filter((event) => event.cart_aplicado).length
  const cartEjecutadoCount = runtimeEvents.filter((event) => event.cart_ejecutado).length
  const entradasParcialesCount = runtimeEvents.filter((event) => event.calidad_entrada === 'parcial').length

  return (
    <AppLayout>
    <div style={{ minHeight: '100%', background: BG, color: TEXT, fontFamily: "'Inter', 'Segoe UI', sans-serif" }}>
      <header style={{ background: CARD, borderBottom: `1px solid ${BORDER}`, padding: '14px 28px', display: 'flex', alignItems: 'center', gap: 12, position: 'sticky', top: 0, zIndex: 100 }}>
        <Icon name="biotech" size={22} />
        <div>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Panel del modelo de recomendaciones</div>
          <div style={{ fontSize: 11, color: MUTED }}>/dev/inittest</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button
            onClick={() => void cargar()}
            style={{ background: 'transparent', border: `1px solid ${BORDER}`, color: TEXT, borderRadius: 8, padding: '7px 14px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Icon name="refresh" size={15} /> Actualizar
          </button>
          <button
            onClick={() => void invalidarCache()}
            disabled={trabajando}
            style={{ background: trabajando ? '#b7b1aa' : ACCENT, border: 'none', color: '#fff', borderRadius: 8, padding: '7px 14px', cursor: trabajando ? 'not-allowed' : 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Icon name={trabajando ? 'autorenew' : 'cached'} size={15} />
            {trabajando ? 'Invalidando...' : 'Invalidar caché'}
          </button>
          <button
            onClick={() => navigate('/dashboard')}
            style={{ background: 'transparent', border: `1px solid ${BORDER}`, color: MUTED, borderRadius: 8, padding: '7px 14px', cursor: 'pointer', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Icon name="arrow_back" size={15} /> Volver
          </button>
        </div>
      </header>

      <div style={{ maxWidth: 1080, margin: '0 auto', padding: '26px 20px 60px' }}>
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '11px 16px', marginBottom: 24, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Icon name="construction" size={18} />
          <span style={{ fontSize: 12, color: '#92400e' }}>
            <strong>Entorno de desarrollo.</strong> Esta vista no forma parte del producto: sólo sirve para
            seguir el avance del modelo mientras se entrena.
          </span>
        </div>

        {aviso && (
          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '11px 16px', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Icon name="check_circle" size={18} />
            <span style={{ fontSize: 12, color: '#166534' }}>{aviso}</span>
          </div>
        )}

        {error && (
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '11px 16px', marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Icon name="error_outline" size={18} />
            <span style={{ fontSize: 12, color: '#991b1b' }}>{error}</span>
          </div>
        )}

        {loading && !data && (
          <div style={{ textAlign: 'center', padding: 70, color: MUTED }}>
            <Icon name="autorenew" size={40} />
            <p style={{ fontSize: 12 }}>Leyendo el estado del modelo…</p>
          </div>
        )}

        {data && (
          <>
            <Section title="Entrada en tiempo real desde PostgreSQL" icon="sensors">
              <Panel>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: TEXT }}>
                    <span style={{ width: 9, height: 9, borderRadius: '50%', background: '#22c55e', boxShadow: '0 0 0 4px #dcfce7' }} />
                    Actualización cada 3 segundos · último sondeo: {fecha(runtimeUpdated)}
                  </div>
                  <button
                    type="button"
                    onClick={() => void cargarRuntime()}
                    style={{ background: '#fff', border: `1px solid ${BORDER}`, color: TEXT, borderRadius: 8, padding: '7px 12px', cursor: 'pointer', fontSize: 11, display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <Icon name="refresh" size={14} /> Actualizar monitor
                  </button>
                </div>
                <p style={{ margin: '0 0 16px', color: MUTED, fontSize: 11, lineHeight: 1.5 }}>
                  Muestra solo las 4 inferencias más recientes y el vector exacto que recibió CART al calcular una recomendación sin caché. La utilidad indica si la predicción se aplicó y había productos compatibles; no mide compras ni confirma por sí sola que la recomendación fue acertada. No guarda nombre, correo ni fecha de nacimiento. Una respuesta cacheada no vuelve a ejecutar el modelo.
                </p>
                {runtimeError && (
                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', borderRadius: 8, padding: 10, fontSize: 11, marginBottom: 12 }}>
                    {runtimeError}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 16 }}>
                  <StatCard label="Últimas inferencias" value={runtimeEvents.length} sub="Se muestran hasta 4" />
                  <StatCard label="CART ejecutado" value={cartEjecutadoCount} sub="Predicción calculada" color="#2563eb" />
                  <StatCard label="CART aplicado" value={cartAplicadoCount} sub="Sin reemplazo por reglas" color={OK} />
                  <StatCard label="Datos parciales" value={entradasParcialesCount} sub="Campos sustituidos por valores seguros" color={entradasParcialesCount ? WARN : OK} />
                </div>
                {runtimeEvents.length === 0 ? (
                  <div style={{ padding: '28px 16px', textAlign: 'center', border: `1px dashed ${BORDER}`, borderRadius: 10, color: MUTED, fontSize: 12 }}>
                    Esperando una solicitud de recomendación que llegue al modelo. Actualiza las preferencias de un cliente y vuelve a consultar sus recomendaciones para generar una entrada nueva.
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 10 }}>
                    {runtimeEvents.map((event, index) => {
                      const utility = utilidadRuntime(event.utilidad_tecnica)
                      return (
                        <article key={`${event.registrado_en}-${index}`} style={{ border: `1px solid ${BORDER}`, borderRadius: 10, padding: 14, background: '#fff' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                            <div>
                              <strong style={{ color: TEXT, fontSize: 12 }}>{fecha(event.registrado_en)}</strong>
                              <div style={{ color: MUTED, fontSize: 10, marginTop: 3 }}>
                                Cliente {event.cliente_ref} · Modelo {event.modelo_version ?? 'no disponible'} · {event.duracion_ms.toFixed(1)} ms
                              </div>
                            </div>
                            <span style={{ borderRadius: 20, padding: '5px 9px', fontSize: 10, fontWeight: 700, color: utility.color, background: utility.bg }}>
                              {utility.label}
                            </span>
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: 8, margin: '12px 0', fontSize: 11 }}>
                            <div>Predicción CART: <b>{event.prediccion_cart ?? 'sin predicción'}</b></div>
                            <div>Categoría final: <b>{event.categoria_final ?? 'ninguna'}</b></div>
                            <div>Productos compatibles: <b>{event.productos_disponibles}</b></div>
                            <div>Restricciones aplicadas: <b>{event.restricciones_aplicadas}</b></div>
                            <div>Entrada: <b style={{ color: event.calidad_entrada === 'completa' ? '#15803d' : '#b45309' }}>{event.calidad_entrada === 'completa' ? 'completa' : `parcial · ${event.campos_sin_dato.map(etiquetaFeature).join(', ')}`}</b></div>
                            <div>Confianza de hoja: <b>{event.confianza_hoja == null ? '—' : PORCENTAJE(event.confianza_hoja)}</b></div>
                          </div>
                          {event.features && Object.keys(event.features).length > 0 ? (
                            <details>
                              <summary style={{ color: ACCENT, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>Ver vector de entrada CART ({Object.keys(event.features).length} variables)</summary>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 6, marginTop: 10 }}>
                                {Object.entries(event.features).map(([name, value]) => (
                                  <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: `1px solid ${BORDER}`, padding: '4px 0', fontSize: 10 }}>
                                    <span style={{ color: MUTED }}>{etiquetaFeature(name)}</span>
                                    <b style={{ color: value ? ACCENT : TEXT }}>{Number(value).toFixed(Number.isInteger(value) ? 0 : 2)}</b>
                                  </div>
                                ))}
                              </div>
                            </details>
                          ) : (
                            <div style={{ color: MUTED, fontSize: 10 }}>CART no recibió un vector usable en esta entrada.</div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </Panel>
            </Section>

            {/* 1. Estado del artefacto */}
            <Section title="Estado del modelo" icon="memory">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                <StatCard
                  label="Estado"
                  value={data.disponible ? 'Activo' : 'Sin entrenar'}
                  color={data.disponible ? OK : BAD}
                  sub={data.disponible ? 'Cargado y en uso' : 'Ejecuta train_cart.py'}
                />
                <StatCard label="Versión" value={data.version ?? '—'} sub={fecha(data.entrenado_en)} />
                <StatCard label="Ejemplos" value={data.filas ?? '—'} sub="Filas de entrenamiento" />
                <StatCard
                  label="Profundidad"
                  value={data.hiperparametros?.max_depth ?? '—'}
                  sub={`Criterio ${data.hiperparametros?.criterion ?? '—'}`}
                />
                <StatCard
                  label="Fine-tuning"
                  value={data.finetuning?.pendientes ?? 0}
                  color={data.finetuning?.pendientes ? WARN : OK}
                  sub="Conocimiento pendiente"
                />
              </div>
            </Section>

            {/* 2. Métricas sobre el conjunto de prueba */}
            {m?.accuracy != null && (
              <Section title="Rendimiento" icon="insights">
                <Panel>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, marginBottom: 18 }}>
                    <Gauge value={m.accuracy} label="Accuracy" />
                    {m.f1_weighted != null && <Gauge value={m.f1_weighted} label="F1 ponderado" />}
                    {m.f1_macro != null && <Gauge value={m.f1_macro} label="F1 macro" />}
                    {m.cv_f1_weighted != null && <Gauge value={m.cv_f1_weighted} label="F1 validación" />}
                  </div>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 8 }}>
                    POR ETIQUETA (conjunto de prueba)
                  </div>
                  {m.reporte_por_clase && (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr>
                          {['Etiqueta', 'Categoría', 'Precisión', 'Recall', 'F1', 'Casos'].map((h, i) => (
                            <th key={h} style={{ padding: '6px 8px', textAlign: i === 1 ? 'left' : 'right', color: MUTED, fontWeight: 600, fontSize: 11, borderBottom: `1px solid ${BORDER}` }}>
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(m.reporte_por_clase)
                          .filter(([k]) => !['accuracy', 'macro avg', 'weighted avg'].includes(k))
                          .map(([label, v]) => {
                            const nombre = data.labels?.[label]?.nombre ?? label
                            const flojo = v['f1-score'] ?? 0
                            return (
                              <tr key={label} style={{ borderBottom: `1px solid ${BORDER}44` }}>
                                <td style={{ padding: '7px 8px', color: ACCENT, fontWeight: 700 }}>{label}</td>
                                <td style={{ padding: '7px 8px', textAlign: 'left', color: TEXT }}>{nombre}</td>
                <td style={{ padding: '7px 8px', textAlign: 'right', color: TEXT }}>{PORCENTAJE(v.precision)}</td>
                                <td style={{ padding: '7px 8px', textAlign: 'right', color: TEXT }}>{PORCENTAJE(v.recall)}</td>
                                <td style={{ padding: '7px 8px', textAlign: 'right', color: flojo < 0.5 ? BAD : flojo < 0.75 ? WARN : OK, fontWeight: 700 }}>
                                  {PORCENTAJE(flojo)}
                                </td>
                                <td style={{ padding: '7px 8px', textAlign: 'right', color: MUTED }}>{v.support}</td>
                              </tr>
                            )
                          })}
                      </tbody>
                    </table>
                  )}
                  {data.split && (
                    <div style={{ marginTop: 14, fontSize: 11, color: MUTED }}>
                      Partición: {data.split.train_rows} entrenamiento / {data.split.test_rows} prueba
                      {data.split.stratify ? ', estratificada' : ''} (semilla {data.split.random_state}).
                    </div>
                  )}
                </Panel>
              </Section>
            )}

            {/* 3. Los datos que el modelo está usando AHORA */}
            <Section title="Datos de entrenamiento" icon="dataset">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
                <Panel>
                  <Row k="Origen" v={ds?.origen ?? '—'} mono />
                  <Row k="Ejemplos en el entrenamiento" v={ds?.filas_entrenamiento ?? '—'} />
                  <Row k="SHA-256 del dataset" v={<code style={{ fontSize: 10 }}>{ds?.sha256_entrenamiento?.slice(0, 16) ?? '—'}…</code>} />
                  <Row k="Desbalance máx/min" v={ds?.desequilibrio != null ? ds.desequilibrio.toFixed(2) : '—'} />
                  <Row k="En disco ahora" v={disco?.existe ? 'Sí' : 'No'} />
                  <Row k="Tamaño actual" v={bytes(disco?.bytes)} />
                  <Row k="Filas en el CSV actual" v={disco?.filas_actuales ?? '—'} />
                  <Row k="Modificado" v={fecha(disco?.modificado_en)} />
                </Panel>

                <Panel>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 10 }}>
                    LIMPIEZA AL ENTRENAR
                  </div>
                  <Row k="Filas antes → después" v={`${ds?.limpieza?.filas_antes ?? '—'} → ${ds?.limpieza?.filas_despues ?? '—'}`} />
                  <Row k="Duplicados eliminados" v={ds?.limpieza?.duplicados_eliminados ?? '—'} />
                  <Row k="Rangos corregidos" v={ds?.limpieza?.rangos_invalidos_corregidos ?? '—'} />
                  <Row k="Etiquetas inválidas" v={ds?.limpieza?.etiquetas_invalidas_descartadas ?? '—'} />
                  {ds?.limpieza?.imputacion &&
                    Object.entries(ds.limpieza.imputacion).map(([k, v]) => (
                      <Row key={k} k={`Mediana imputada · ${k}`} v={String(v)} />
                    ))}
                </Panel>
              </div>

              {deriva && (
                <div style={{ marginTop: 12, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '11px 16px', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <Icon name="warning" size={18} />
                  <span style={{ fontSize: 12, color: '#92400e' }}>
                    El CSV cambió <strong>después</strong> del último entrenamiento. El modelo actual
                    no ha visto estos datos: vuelve a ejecutar <code>train_cart.py</code> para recogerlos.
                  </span>
                </div>
              )}

              {data.distribucion_clases && (
                <div style={{ marginTop: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 8 }}>
                    EJEMPLOS POR ETIQUETA
                  </div>
                  <Panel><Barras data={data.distribucion_clases} /></Panel>
                </div>
              )}
            </Section>

            {/* 4. Cargar un dataset y reentrenar */}
            <Section title="Revisar datos y reentrenar" icon="upload_file">
              <Panel>
                <p style={{ margin: '0 0 16px', color: MUTED, fontSize: 12 }}>
                  Primero analiza el CSV para ver limpieza, cobertura por categoría y métricas estimadas. El reentrenamiento usa el contenido completo del archivo seleccionado; incluye allí los registros anteriores que quieras conservar.
                </p>
                <input
                  ref={inputArchivo}
                  type="file"
                  accept=".csv,text/csv"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const archivo = e.target.files?.[0]
                    if (archivo) void subirArchivo(archivo)
                    e.target.value = '' // permite resubir el mismo archivo
                  }}
                />

                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <button
                    onClick={() => inputArchivo.current?.click()}
                    disabled={subiendo}
                    style={{
                      background: subiendo ? '#f5f1eb' : CARD, border: `1px solid ${ACCENT}`, color: ACCENT,
                      borderRadius: 8, padding: '9px 16px', cursor: subiendo ? 'not-allowed' : 'pointer',
                      fontSize: 12, display: 'flex', alignItems: 'center', gap: 8,
                    }}
                  >
                    <Icon name="upload_file" size={16} />
                    {subiendo ? 'Leyendo archivo...' : 'Elegir archivo CSV'}
                  </button>
                  <span style={{ fontSize: 11, color: MUTED, flex: 1, minWidth: 200 }}>
                    Columnas esperadas: <code style={{ color: ACCENT }}>Hipertensión, Objetivo, IMC, Edad, Somatotipo, Nivel de Experiencia, Categoria</code>.
                    La columna <code style={{ color: ACCENT }}>Categoria</code> debe traer H1, H2, H3 o H4.
                  </span>
                </div>

                {errorSubida && (
                  <div style={{ marginTop: 12, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <Icon name="error_outline" size={16} />
                    <span style={{ fontSize: 12, color: '#991b1b' }}>{errorSubida}</span>
                  </div>
                )}

                {subido && (
                  <div style={{ marginTop: 14, borderTop: `1px solid ${BORDER}44`, paddingTop: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ fontSize: 12, color: TEXT, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Icon name="description" size={16} />
                        <code style={{ color: '#15803d' }}>{subido.archivo}</code>
                        <span style={{ color: MUTED }}>({bytes(subido.bytes)})</span>
                      </div>
                      <button
                        onClick={() => void analizarDataset()}
                        disabled={!subido.entrenable || analizando}
                        style={{
                          background: ACCENT, border: 'none', color: '#fff',
                          borderRadius: 8, padding: '8px 16px', fontSize: 12,
                          cursor: !subido.entrenable || analizando ? 'not-allowed' : 'pointer',
                          opacity: !subido.entrenable || analizando ? 0.65 : 1,
                          display: 'flex', alignItems: 'center', gap: 6,
                        }}
                      >
                        <Icon name={analizando ? 'autorenew' : 'analytics'} size={16} />
                        {analizando ? 'Analizando el impacto…' : analisis ? 'Volver a analizar' : 'Ver impacto antes de entrenar'}
                      </button>
                    </div>

                    <div style={{ marginTop: 12 }}>
                      <Row k="Filas" v={`${subido.validacion.filas} (${subido.validacion.filas_utiles} utilizables)`} />
                      <Row
                        k="Etiquetas detectadas"
                        v={Object.entries(subido.validacion.etiquetas).map(([k, v]) => `${k}:${v}`).join('  ') || '—'}
                      />
                      {subido.validacion.filas_invalidas > 0 && (
                        <Row k="Filas descartadas" v={`${subido.validacion.filas_invalidas} (etiqueta no válida)`} />
                      )}
                    </div>

                    {!subido.entrenable && (
                      <div style={{ marginTop: 10, color: WARN, fontSize: 11, display: 'flex', gap: 6, alignItems: 'center' }}>
                        <Icon name="info" size={15} />
                        Se necesitan al menos {subido.minimo_filas} filas utilizables para entrenar.
                      </div>
                    )}

                    {analisis && (
                      <div style={{ marginTop: 18, padding: 16, borderRadius: 10, border: `1px solid ${analisis.utilidad_estimada === 'mejora' ? '#bbf7d0' : analisis.utilidad_estimada === 'baja' ? '#fecaca' : '#fde68a'}`, background: analisis.utilidad_estimada === 'mejora' ? '#f0fdf4' : analisis.utilidad_estimada === 'baja' ? '#fef2f2' : '#fffbeb' }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 14 }}>
                          <Icon name={analisis.utilidad_estimada === 'mejora' ? 'trending_up' : analisis.utilidad_estimada === 'baja' ? 'warning' : 'compare_arrows'} size={21} />
                          <div>
                            <strong style={{ color: analisis.utilidad_estimada === 'mejora' ? '#15803d' : analisis.utilidad_estimada === 'baja' ? '#b91c1c' : '#92400e', fontSize: 14 }}>
                              {analisis.utilidad_estimada === 'mejora' ? 'El CSV muestra una mejora preliminar' : analisis.utilidad_estimada === 'baja' ? 'El resultado preliminar es menor' : analisis.utilidad_estimada === 'similar' ? 'El resultado es similar al modelo actual' : 'No hay modelo anterior para comparar'}
                            </strong>
                            <div style={{ color: '#57534e', fontSize: 11, marginTop: 3 }}>
                              {analisis.delta_f1_weighted == null ? 'Se puede crear la primera versión del modelo con este conjunto.' : `Cambio estimado de F1 ponderado: ${analisis.delta_f1_weighted >= 0 ? '+' : ''}${(analisis.delta_f1_weighted * 100).toFixed(2)} puntos porcentuales.`}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                          <div><small>Filas limpias</small><div><b>{analisis.filas_utilizables}</b> / {analisis.filas_originales}</div></div>
                          <div><small>Accuracy actual</small><div><b>{analisis.modelo_actual?.accuracy == null ? '—' : PORCENTAJE(analisis.modelo_actual.accuracy)}</b></div></div>
                          <div><small>Accuracy candidato</small><div><b>{PORCENTAJE(analisis.candidato.accuracy)}</b></div></div>
                          <div><small>F1 actual</small><div><b>{analisis.modelo_actual?.f1_weighted == null ? '—' : PORCENTAJE(analisis.modelo_actual.f1_weighted)}</b></div></div>
                          <div><small>F1 candidato</small><div><b>{PORCENTAJE(analisis.candidato.f1_weighted)}</b></div></div>
                          <div><small>Desbalance</small><div><b>{analisis.desbalance_nuevo.toFixed(2)}×</b></div></div>
                        </div>
                        <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                          <div>
                            <small>Ejemplos nuevos por categoría</small>
                            <Barras data={analisis.distribucion_clases} color={ACCENT} />
                          </div>
                          <div style={{ fontSize: 11, color: '#57534e', lineHeight: 1.7 }}>
                            <div>Duplicados descartados: <b>{analisis.duplicados_eliminados}</b></div>
                            <div>Etiquetas inválidas: <b>{analisis.etiquetas_invalidas}</b></div>
                            <div>Categorías sin ejemplos: <b>{analisis.clases_sin_datos.join(', ') || 'ninguna'}</b></div>
                            <div>Categorías nuevas respecto al modelo: <b>{analisis.clases_nuevas.join(', ') || 'ninguna'}</b></div>
                          </div>
                        </div>
                        <p style={{ color: '#706b66', fontSize: 10, margin: '12px 0 0' }}>{analisis.nota}</p>
                        <button
                          onClick={() => void reentrenar()}
                          disabled={!subido.entrenable}
                          style={{ marginTop: 14, background: ACCENT, border: 'none', color: '#fff', borderRadius: 8, padding: '9px 16px', fontSize: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}
                        >
                          <Icon name="model_training" size={16} /> Reentrenar con estos datos
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </Panel>
            </Section>

            {/* 5. Reentrenamientos en curso (tiempo real) */}
            <Section title="Reentrenamientos" icon="monitoring">
              {entrenamientos.length === 0 ? (
                <Panel>
                  <span style={{ fontSize: 12, color: MUTED }}>
                    Todavía no se ha lanzado ninguno desde este panel.
                  </span>
                </Panel>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {entrenamientos.map((t) => (
                    <Panel key={t.id}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ fontSize: 12, color: TEXT, display: 'flex', alignItems: 'center', gap: 8 }}>
                          {EN_CURSO.has(t.estado) && <Icon name="autorenew" size={15} />}
                          <span style={{ color: COLOR_ESTADO[t.estado], fontWeight: 700 }}>
                            {t.estado === 'ejecutando' ? 'En curso' : t.estado === 'completado' ? 'Completado' : t.estado === 'error' ? 'Error' : 'En cola'}
                          </span>
                          <code style={{ color: MUTED, fontSize: 11 }}>{t.id}</code>
                        </div>
                        <span style={{ fontSize: 11, color: MUTED }}>{fecha(t.iniciada_en)}</span>
                      </div>

                      {/* Barra de progreso por fases (no es un porcentaje de cómputo real) */}
                      <div style={{ marginTop: 10, background: BORDER, borderRadius: 4, height: 8, overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${t.progreso}%`, background: COLOR_ESTADO[t.estado], transition: 'width 0.4s ease' }} />
                      </div>
                      <div style={{ marginTop: 6, fontSize: 11, color: MUTED }}>
                        <b style={{ color: COLOR_ESTADO[t.estado] }}>{t.fase}</b> · {t.mensaje} · {t.progreso}%
                      </div>

                      {t.estado === 'completado' && t.resultado && (
                        <div style={{ marginTop: 12, borderTop: `1px solid ${BORDER}44`, paddingTop: 10 }}>
                          <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, color: TEXT }}>Accuracy <b style={{ color: OK }}>{PORCENTAJE(t.resultado.accuracy)}</b></span>
                            <span style={{ fontSize: 12, color: TEXT }}>F1 <b style={{ color: OK }}>{PORCENTAJE(t.resultado.f1_weighted)}</b></span>
                            <span style={{ fontSize: 12, color: TEXT }}>Filas <b style={{ color: ACCENT }}>{t.resultado.filas_entrenadas}</b></span>
                            <span style={{ fontSize: 12, color: TEXT }}>Profundidad <b>{t.resultado.profundidad}</b></span>
                          </div>
                        </div>
                      )}

                      {t.estado === 'error' && (
                        <div style={{ marginTop: 10, color: '#b91c1c', fontSize: 12 }}>{t.mensaje}</div>
                      )}

                      {t.eventos.length > 0 && (
                        <details style={{ marginTop: 10 }}>
                          <summary style={{ fontSize: 11, color: MUTED, cursor: 'pointer' }}>Ver fases ({t.eventos.length})</summary>
                          <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {t.eventos.map((e, i) => (
                              <div key={i} style={{ fontSize: 11, color: MUTED, display: 'flex', gap: 8 }}>
                                <span style={{ color: TEXT, minWidth: 110 }}>{e.fase}</span>
                                <span>{e.mensaje}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </Panel>
                  ))}
                </div>
              )}
            </Section>

            {/* 6. Cola de fine-tuning */}
            <Section title="Fine-tuning pendiente" icon="school">
              <Panel>
                {!data.finetuning?.disponible ? (
                  <span style={{ fontSize: 12, color: MUTED }}>No se pudo leer la cola de conocimiento.</span>
                ) : data.finetuning.pendientes === 0 ? (
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <Icon name="check_circle" size={18} />
                    <span style={{ fontSize: 12, color: '#15803d' }}>
                      Sin conocimiento pendiente. Lo añadido con <code>POST /recommendations/knowledge</code>{' '}
                      aparecerá aquí hasta que se use en un entrenamiento.
                    </span>
                  </div>
                ) : (
                  <>
                    <div style={{ fontSize: 12, color: TEXT, marginBottom: 10 }}>
                      <strong style={{ color: WARN }}>{data.finetuning.pendientes}</strong> entradas en espera
                      (las más recientes primero):
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {data.finetuning.muestras.map((texto, i) => (
                        <div key={i} style={{ background: BG, border: `1px solid ${BORDER}`, borderRadius: 6, padding: '8px 12px', fontSize: 12, color: TEXT }}>
                          {texto}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </Panel>
            </Section>

            {/* 7. Las variables que mira el modelo */}
            <Section title="Variables del modelo" icon="account_tree">
              <Panel>
                <div style={{ fontSize: 11, color: MUTED, marginBottom: 12 }}>
                  {data.features.length} variables de entrada. Las que llevan valor de umbral no se
                  inactivan como 0/1: el modelo ve la categoria concreta.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {data.features.map((f) => {
                    const oneHot = f.includes('=')
                    const numerica = !oneHot && ['imc', 'edad'].includes(f)
                    const color = oneHot ? OK : numerica ? WARN : ACCENT
                    return (
                      <span
                        key={f}
                        style={{ background: `${color}18`, border: `1px solid ${color}55`, color, borderRadius: 5, padding: '2px 9px', fontSize: 11, fontFamily: 'monospace' }}
                      >
                        {f}
                      </span>
                    )
                  })}
                </div>
                {data.defaults && (
                  <div style={{ marginTop: 14, borderTop: `1px solid ${BORDER}44`, paddingTop: 12 }}>
                    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 8 }}>
                      VALOR POR DEFECTO CUANDO FALTA EL DATO
                    </div>
                    {Object.entries(data.defaults).map(([k, v]) => (
                      <Row key={k} k={k} v={String(v)} />
                    ))}
                  </div>
                )}
              </Panel>
            </Section>

            {/* 8. Etiquetas y artefactos en disco */}
            <Section title="Etiquetas y artefactos" icon="inventory_2">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
                <Panel>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 10 }}>
                    ETIQUETAS DEL MODELO
                  </div>
                  {Object.entries(data.labels ?? {}).map(([key, info]) => (
                    <div key={key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 9 }}>
                      <span style={{ background: ACCENT, color: '#fff', borderRadius: 4, padding: '1px 7px', fontSize: 11, fontWeight: 800 }}>{key}</span>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 600 }}>{info.nombre}</div>
                        <div style={{ fontSize: 11, color: MUTED }}>categoría: {info.categoria}</div>
                      </div>
                    </div>
                  ))}
                </Panel>
                <Panel>
                  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1, color: MUTED, marginBottom: 10 }}>
                    ARCHIVOS GENERADOS
                  </div>
                  {data.artefactos.map((a) => (
                    <Row
                      key={a.nombre}
                      k={a.nombre}
                      v={a.existe ? `${bytes(a.bytes)} · ${fecha(a.modificado_en)}` : 'No encontrado'}
                    />
                  ))}
                  <div style={{ marginTop: 10, fontSize: 11, color: MUTED }}>
                    Reentrenar: <code style={{ color: WARN }}>python API\controllers\modeloML\train_cart.py</code>
                  </div>
                </Panel>
              </div>
            </Section>
          </>
        )}
      </div>
    </div>
    </AppLayout>
  )
}
