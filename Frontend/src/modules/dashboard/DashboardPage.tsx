import { useCallback, useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { AppLayout } from '../layout/AppLayout'
import { useAuth } from '../auth/AuthContext'
import { navigate } from '../navigation'
import { BASE_API_URL, dashboardApi, type MonthlyReport, type ReportPeriods } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { etiquetaPago } from '../ventas/pagos'
import bolfLogo from '../../assets/bolf.png'

/** El panel se refresca solo cada 15 s (y al volver a la pestaña). */
const REFRESH_MS = 15000
const ACCENT = '#ff6255'

interface Sugerencia {
  tipo: string
  texto: string
}

interface DashboardData {
  kpis: {
    total_ingresos_mes: number
    total_ventas_mes: number
    clientes_unicos_mes: number
    valor_inventario_costo: number
    valor_inventario_venta: number
    reservas_pendientes: number
    alertas_criticas: number
    alertas_advertencia: number
  }
  productos_mas_vendidos: Array<{ id_producto: number; nombre: string; unidades: number; ingresos: number }>
  empleados_destacados: Array<{ id_empleado: number; nombre: string; ventas: number; total: number }>
  clientes_fieles: Array<{ id_cliente: number; nombre: string; compras: number; total: number; puntos_fidelidad: number }>
  rentabilidad_reabastecimiento: Array<{ id_producto: number; nombre: string; unidades: number; margen_unitario: number; margen_total: number }>
  alertas_inventario: Array<{
    id_producto: number; nombre: string; stock_total: number; vence_en: string | null;
    stock_vendible: number; categoria: string | null
  }>
  sugerencias: Sugerencia[]
}

interface ChartData {
  ventas_7d: Array<{ fecha: string; ventas: number; ingresos: number }>
  ventas_30d: Array<{ fecha: string; ventas: number; ingresos: number }>
  top_productos: Array<{ nombre: string; unidades: number; ingresos: number }>
  metodos_pago: Array<{ metodo_pago: string; cantidad: number; total: number }>
  stock_por_categoria: Array<{ categoria: string; stock_vendible: number }>
  ingresos_por_categoria: Array<{ categoria: string; ingresos: number; unidades: number }>
  reservas_por_estado: Array<{ estado: string; cantidad: number }>
  top_empleados: Array<{ nombre: string; ventas: number; total: number }>
}

/** Icono/color por tipo de sugerencia (sin emojis: se usan iconos de Material). */
const SUGERENCIA_META: Record<string, { icono: string; color: string; bg: string; borde: string; etiqueta: string }> = {
  critico: { icono: 'report_problem', color: '#b91c1c', bg: '#fef2f2', borde: '#fecaca', etiqueta: 'Urgente' },
  bajo: { icono: 'warning', color: '#b45309', bg: '#fffbeb', borde: '#fde68a', etiqueta: 'Atención' },
  vencimiento: { icono: 'event_busy', color: '#b45309', bg: '#fffbeb', borde: '#fde68a', etiqueta: 'Vencimiento' },
  margen: { icono: 'trending_up', color: '#15803d', bg: '#f0fdf4', borde: '#bbf7d0', etiqueta: 'Oportunidad' },
  cliente: { icono: 'workspace_premium', color: '#3730a3', bg: '#eef2ff', borde: '#c7d2fe', etiqueta: 'Fidelidad' },
  tendencia: { icono: 'insights', color: '#1d4ed8', bg: '#eff6ff', borde: '#bfdbfe', etiqueta: 'Análisis' },
  ok: { icono: 'check_circle', color: '#15803d', bg: '#f0fdf4', borde: '#bbf7d0', etiqueta: 'Saludable' },
}

const ESTADO_RESERVA_COLOR: Record<string, string> = {
  pendiente: '#f59e0b',
  aprobada: '#2563eb',
  retirada: '#22c55e',
  vencida: '#ef4444',
  cancelada: '#9ca3af',
}

const ESTADO_RESERVA_LABEL: Record<string, string> = {
  pendiente: 'Pendientes',
  aprobada: 'Aprobadas',
  retirada: 'Retiradas',
  vencida: 'Vencidas',
  cancelada: 'Canceladas',
}

export function DashboardPage() {
  const { user } = useAuth()
  const rol = user?.id_rol
  const userId = user?.id_usuario
  const [data, setData] = useState<DashboardData | null>(null)
  const [charts, setCharts] = useState<ChartData | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [error, setError] = useState('')
  const [reportOpen, setReportOpen] = useState(false)
  const [reportStart, setReportStart] = useState(currentMonthValue())
  const [reportEnd, setReportEnd] = useState(currentMonthValue())
  const [reportYearStart, setReportYearStart] = useState(() => Number(currentMonthValue().slice(0, 4)))
  const [reportYearEnd, setReportYearEnd] = useState(() => Number(currentMonthValue().slice(0, 4)))
  const [reportPeriods, setReportPeriods] = useState<ReportPeriods>({ meses: [], anios: [] })
  const [reportPeriodsLoading, setReportPeriodsLoading] = useState(false)
  const [reportBusy, setReportBusy] = useState(false)
  const [reportError, setReportError] = useState('')
  const reportStartPosition = Math.max(0, reportPeriods.meses.indexOf(reportStart))
  const reportEndPosition = Math.max(reportStartPosition, reportPeriods.meses.indexOf(reportEnd))
  const reportSliderMin = reportPeriods.meses.findIndex((month) => Number(month.slice(0, 4)) === reportYearStart)
  const reportSliderMax = reportPeriods.meses.reduce(
    (last, month, index) => Number(month.slice(0, 4)) === reportYearEnd ? index : last,
    -1,
  )

  const cargar = useCallback(async (silent = false) => {
    if (rol !== 1 && rol !== 2 && rol !== 3) return
    if (silent) setRefreshing(true)
    else setLoading(true)
    try {
      const token = localStorage.getItem('bolfitness_token')
      const [dashRes, chartsRes] = await Promise.all([
        fetch(`${BASE_API_URL}/system/dashboard`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${BASE_API_URL}/system/dashboard/charts`, { headers: { Authorization: `Bearer ${token}` } }),
      ])

      if (!dashRes.ok) throw new Error('Error al cargar dashboard')
      if (!chartsRes.ok) throw new Error('Error al cargar gráficos')

      const [dashData, chartsData] = await Promise.all([dashRes.json(), chartsRes.json()])
      setData(dashData)
      setCharts(chartsData)
      setError('')
      setLastUpdated(new Date())
    } catch (err: unknown) {
      // En refrescos automáticos no rompemos la vista: se conserva lo último cargado.
      if (!silent) setError(getFriendlyErrorMessage(err, 'No se pudieron cargar las métricas.'))
    } finally {
      if (silent) setRefreshing(false)
      else setLoading(false)
    }
  }, [rol])

  useEffect(() => { cargar() }, [cargar])

  // Refresco automático: cada 15 s y cada vez que la pestaña vuelve a estar visible.
  useEffect(() => {
    if (!userId) return
    const tick = () => { if (document.visibilityState === 'visible') void cargar(true) }
    const id = window.setInterval(tick, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void cargar(true) }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [cargar, userId])

  const names: Record<number, [string, string]> = {
    1: ["Panel de Control General", "Visión global: rendimiento financiero, salud del inventario y actividad del equipo."],
    2: ["Punto de venta", "Registra ventas, consulta clientes y revisa el historial de transacciones."],
    3: ["Control Maestro de Inventario", "Administra existencias, productos y movimientos de entrada y salida."],
    4: ["Tu catálogo personalizado", "Explora productos seleccionados según tus recomendaciones de bienestar."],
  }

  const [title, subtitle] = names[user?.id_rol ?? 1] || names[4]

  const renderButton = () => {
    if (user?.id_rol === 1) {
      return (
        <div className="button-row" style={{ gap: 10 }}>
          <button className="btn primary" onClick={() => navigate('/ventas')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>point_of_sale</span>
            Ver Ventas
          </button>
          <button className="btn outline" onClick={() => navigate('/reservas')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>bookmark</span>
            Reservas
          </button>
          <button className="btn outline" onClick={() => navigate('/empleados')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>groups</span>
            Empleados
          </button>
          <button className="btn outline" onClick={() => void abrirSelectorReporte()}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>picture_as_pdf</span>
            Exportar reportes
          </button>
        </div>
      )
    }
    if (user?.id_rol === 2) {
      return (
        <div className="button-row" style={{ gap: 10 }}>
          <button className="btn primary" onClick={() => navigate('/mis-ventas')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>receipt_long</span>
            Mis Ventas
          </button>
          <button className="btn outline" onClick={() => navigate('/reservas')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>bookmark</span>
            Reservas
          </button>
          <button className="btn outline" onClick={() => navigate('/clientes')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>people</span>
            Clientes
          </button>
        </div>
      )
    }
    if (user?.id_rol === 3) {
      return (
        <div className="button-row" style={{ gap: 10 }}>
          <button className="btn primary" onClick={() => navigate('/productos')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>inventory_2</span>
            Ver Inventario
          </button>
          <button className="btn outline" onClick={() => navigate('/empleados')}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>groups</span>
            Empleados
          </button>
        </div>
      )
    }
    return null
  }

  const fmt = (n: number) => n.toLocaleString('es-BO', { minimumFractionDigits: 2 })
  const fmtInt = (n: number) => n.toLocaleString('es-BO')

  const horaActualizacion = lastUpdated
    ? lastUpdated.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—'

  // Series completas (rellenan con 0 los días sin ventas) para que los gráficos
  // tengan siempre el mismo eje temporal y no "salten" fechas.
  const ventas30Map = new Map((charts?.ventas_30d ?? []).map((d) => [d.fecha, Number(d.ingresos || 0)]))
  const datos30 = fechasUltimosDias(30).map((f) => ({ fecha: f, ingresos: ventas30Map.get(f) ?? 0 }))
  const ventas7Map = new Map((charts?.ventas_7d ?? []).map((d) => [d.fecha, Number(d.ingresos || 0)]))
  const datos7 = fechasUltimosDias(7).map((f) => ({ etiqueta: diaSemanaCorto(f), valor: ventas7Map.get(f) ?? 0 }))

  const abrirSelectorReporte = async () => {
    setReportOpen(true)
    setReportPeriodsLoading(true)
    setReportError('')
    try {
      const { data: periods } = await dashboardApi.reportPeriods()
      if (periods.meses.length === 0) {
        setReportPeriods({ meses: [], anios: [] })
        setReportError('Todavía no hay ventas registradas para exportar.')
        return
      }
      setReportPeriods(periods)
      setReportStart(periods.meses[0]!)
      setReportEnd(periods.meses[periods.meses.length - 1]!)
      setReportYearStart(periods.anios[0]!)
      setReportYearEnd(periods.anios[periods.anios.length - 1]!)
    } catch (err) {
      setReportError(getFriendlyErrorMessage(err, 'No se pudieron cargar los meses con ventas.'))
    } finally {
      setReportPeriodsLoading(false)
    }
  }

  const exportarReporte = async () => {
    if (!reportStart || !reportEnd || reportStart > reportEnd) {
      setReportError('Selecciona un rango válido: el mes inicial debe ser anterior o igual al final.')
      return
    }
    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      setReportError('El navegador bloqueó la ventana del PDF. Permite ventanas emergentes y vuelve a intentarlo.')
      return
    }
    setReportBusy(true)
    setReportError('')
    try {
      const { data: report } = await dashboardApi.monthlyReport(reportStart, reportEnd)
      const html = crearHtmlReporte(report, bolfLogo)
      printWindow.document.open()
      printWindow.document.write(html)
      printWindow.document.close()
      await esperarDocumentoImprimible(printWindow)
      printWindow.focus()
      printWindow.print()
      setReportOpen(false)
    } catch (err) {
      printWindow.close()
      setReportError(getFriendlyErrorMessage(err, 'No se pudo preparar el reporte.'))
    } finally {
      setReportBusy(false)
    }
  }

  return (
    <AppLayout>
      <div className="page">
        <section className="hero">
          <span className="eyebrow">
            <span className="material-icons" style={{ fontSize: 14, verticalAlign: 'middle', marginRight: 4 }}>
              {user?.id_rol === 1 ? 'admin_panel_settings' : user?.id_rol === 2 ? 'point_of_sale' : 'inventory_2'}
            </span>
            &nbsp; {user?.rol}
          </span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
          {renderButton()}
        </section>

        {reportOpen && rol === 1 && (
          <div className="modal-overlay" role="dialog" aria-modal="true" aria-labelledby="monthly-report-title">
            <div className="modal" style={{ maxWidth: 520, width: '100%' }}>
              <button className="modal-close-btn" type="button" aria-label="Cerrar" onClick={() => setReportOpen(false)}>
                <span className="material-icons" style={{ fontSize: 18 }}>close</span>
              </button>
              <h2 id="monthly-report-title" style={{ margin: '0 0 6px' }}>Exportar reportes</h2>
              <p style={{ color: '#706b66', fontSize: 13, margin: '0 0 20px' }}>
                Solo aparecen años y meses con ventas registradas. Ajusta el inicio y el final del periodo.
              </p>
              {reportPeriodsLoading ? (
                <p role="status">Cargando periodos con ventas…</p>
              ) : reportPeriods.meses.length > 0 && (
              <>
              <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 0 }}>
                <label>
                  <span>Año inicial</span>
                  <select value={reportYearStart} onChange={(e) => {
                    const year = Number(e.target.value)
                    setReportYearStart(year)
                    setReportStart(reportPeriods.meses.find((value) => Number(value.slice(0, 4)) === year)!)
                  }}>
                    {reportPeriods.anios.filter((year) => year <= reportYearEnd).map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Año final</span>
                  <select value={reportYearEnd} onChange={(e) => {
                    const year = Number(e.target.value)
                    setReportYearEnd(year)
                    setReportEnd([...reportPeriods.meses].reverse().find((value) => Number(value.slice(0, 4)) === year)!)
                  }}>
                    {reportPeriods.anios.filter((year) => year >= reportYearStart).map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="report-range-labels">
                <span>Inicio <b>{etiquetaMes(`${reportStart}-01`)}</b></span>
                <span>Final <b>{etiquetaMes(`${reportEnd}-01`)}</b></span>
              </div>
              <div className="report-month-range">
                <label className="report-month-slider">
                  <span>Mes de inicio <b>{etiquetaMes(`${reportStart}-01`)}</b></span>
                  <input
                    aria-label="Mes inicial del reporte"
                    type="range"
                    min={reportSliderMin < 0 ? 0 : reportSliderMin}
                    max={reportEndPosition}
                    value={reportStartPosition}
                    onChange={(e) => {
                      const position = Math.min(Number(e.target.value), reportEndPosition)
                      const month = reportPeriods.meses[position]
                      if (month) {
                        setReportStart(month)
                        setReportYearStart(Number(month.slice(0, 4)))
                      }
                    }}
                  />
                  <small>{etiquetaMes(reportPeriods.meses[reportSliderMin] ?? reportStart)} – {etiquetaMes(reportEnd)}</small>
                </label>
                <label className="report-month-slider">
                  <span>Mes final <b>{etiquetaMes(`${reportEnd}-01`)}</b></span>
                  <input
                    aria-label="Mes final del reporte"
                    type="range"
                    min={reportStartPosition}
                    max={reportSliderMax < 0 ? reportPeriods.meses.length - 1 : reportSliderMax}
                    value={reportEndPosition}
                    onChange={(e) => {
                      const position = Math.max(Number(e.target.value), reportStartPosition)
                      const month = reportPeriods.meses[position]
                      if (month) {
                        setReportEnd(month)
                        setReportYearEnd(Number(month.slice(0, 4)))
                      }
                    }}
                  />
                  <small>{etiquetaMes(reportStart)} – {etiquetaMes(reportPeriods.meses[reportSliderMax] ?? reportEnd)}</small>
                </label>
              </div>
              </>
              )}
              {reportError && <div className="login-error" role="alert" style={{ marginTop: 14 }}>{reportError}</div>}
              <div className="button-row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
                <button className="btn outline" type="button" onClick={() => setReportOpen(false)} disabled={reportBusy}>Cancelar</button>
                <button className="btn primary" type="button" onClick={() => void exportarReporte()} disabled={reportBusy || reportPeriodsLoading || reportPeriods.meses.length === 0}>
                  <span className="material-icons" style={{ fontSize: 16, marginRight: 5 }}>picture_as_pdf</span>
                  {reportBusy ? 'Preparando…' : 'Generar PDF'}
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="login-error" role="alert" style={{ marginBottom: 20 }}>
            <span className="error-icon" aria-hidden="true"><span className="material-icons" style={{ fontSize: 18 }}>warning</span></span>
            <div className="error-content">{error}</div>
          </div>
        )}

        {loading ? (
          <section className="metrics">
            {[1, 2, 3, 4].map((i) => (
              <article key={i} className="metric" style={{ opacity: 0.6 }}>
                <span className="metric-label">Cargando...</span>
                <strong>—</strong>
              </article>
            ))}
          </section>
        ) : data && (
          <>
            {/* Estado en vivo */}
            <div className="live-bar">
              <span className={`live-dot${refreshing ? ' live-dot--busy' : ''}`} />
              <span className="live-text">
                Actualización automática cada 15 s · Última: <strong>{horaActualizacion}</strong>
              </span>
              <button className="btn outline live-refresh" onClick={() => void cargar(true)} disabled={refreshing}>
                <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle', marginRight: 5 }}>refresh</span>
                {refreshing ? 'Actualizando…' : 'Actualizar ahora'}
              </button>
            </div>

            {/* KPIs Principales */}
            <section className="metrics">
              <article className="metric">
                <span className="metric-label">INGRESOS DEL MES</span>
                <strong>Bs. {fmt(data.kpis.total_ingresos_mes)}</strong>
                <small style={{ color: '#e7675b' }}>{fmtInt(data.kpis.total_ventas_mes)} transacciones</small>
              </article>
              <article className="metric">
                <span className="metric-label">CLIENTES ÚNICOS</span>
                <strong>{fmtInt(data.kpis.clientes_unicos_mes)}</strong>
                <small style={{ color: '#28a882' }}>Con compras este mes</small>
              </article>
              <article className="metric">
                <span className="metric-label">VALOR INVENTARIO (COSTO)</span>
                <strong>Bs. {fmt(data.kpis.valor_inventario_costo)}</strong>
                <small style={{ color: '#6366f1' }}>Venta: Bs. {fmt(data.kpis.valor_inventario_venta)}</small>
              </article>
              <article className="metric">
                <span className="metric-label">RESERVAS PENDIENTES</span>
                <strong>{data.kpis.reservas_pendientes}</strong>
                <small className="metric-alertas">
                  {data.kpis.alertas_criticas > 0 && (
                    <span className="metric-alerta metric-alerta--critica">
                      <span className="material-icons" style={{ fontSize: 13 }}>error</span>
                      {data.kpis.alertas_criticas} críticas
                    </span>
                  )}
                  {data.kpis.alertas_advertencia > 0 && (
                    <span className="metric-alerta metric-alerta--aviso">
                      <span className="material-icons" style={{ fontSize: 13 }}>warning</span>
                      {data.kpis.alertas_advertencia} avisos
                    </span>
                  )}
                  {data.kpis.alertas_criticas === 0 && data.kpis.alertas_advertencia === 0 && (
                    <span className="metric-alerta metric-alerta--ok">
                      <span className="material-icons" style={{ fontSize: 13 }}>check_circle</span>
                      Sin alertas
                    </span>
                  )}
                </small>
              </article>
            </section>

            {/* Sugerencias destacadas */}
            <section className="card sugerencias-card">
              <div className="card-head">
                <div>
                  <h2>
                    <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>lightbulb</span>
                    Sugerencias
                  </h2>
                  <p>Acciones recomendadas a partir de tus datos.</p>
                </div>
                <span className="badge">{data.sugerencias.length}</span>
              </div>
              <div className="sugerencias-grid">
                {data.sugerencias.map((s, i) => {
                  const meta = SUGERENCIA_META[s.tipo] ?? SUGERENCIA_META.tendencia
                  return (
                    <article key={i} className="sugerencia" style={{ background: meta.bg, borderColor: meta.borde }}>
                      <span className="material-icons sugerencia__icono" style={{ color: meta.color }}>{meta.icono}</span>
                      <div className="sugerencia__cuerpo">
                        <span className="sugerencia__etiqueta" style={{ color: meta.color }}>{meta.etiqueta}</span>
                        <p className="sugerencia__texto">{s.texto}</p>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            {/* Gráficos */}
            <section className="dashboard-grid">
              {/* Tendencia 30 días */}
              <article className="card card--wide">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>show_chart</span>
                      Tendencia de ingresos (30 días)
                    </h2>
                    <p>Evolución diaria de los ingresos.</p>
                  </div>
                  <div className="chart-kpi">
                    <span>Total 30 días</span>
                    <strong>Bs. {fmt((charts?.ventas_30d ?? []).reduce((s, d) => s + Number(d.ingresos || 0), 0))}</strong>
                  </div>
                </div>
                <div className="chart-30d">
                  <AreaChart data={datos30} />
                </div>
              </article>

              {/* Ventas 7 días */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>bar_chart</span>
                      Ventas últimos 7 días
                    </h2>
                    <p>Ingresos por día.</p>
                  </div>
                </div>
                <BarChart data={datos7} />
              </article>

              {/* Reservas por estado */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>donut_large</span>
                      Reservas por estado
                    </h2>
                    <p>Distribución del ciclo de reservas.</p>
                  </div>
                </div>
                <div className="card-body">
                  <Donut data={charts?.reservas_por_estado ?? []} />
                </div>
              </article>

              {/* Ingresos por categoría */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>category</span>
                      Ingresos por categoría
                    </h2>
                    <p>Últimos 30 días.</p>
                  </div>
                </div>
                <div className="card-body">
                  <ColumnChart
                    items={(charts?.ingresos_por_categoria ?? []).map((c) => ({ label: c.categoria, valor: Number(c.ingresos || 0) }))}
                    formato={(n) => `Bs. ${fmt(n)}`}
                  />
                </div>
              </article>

              {/* Top productos */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>emoji_events</span>
                      Top 5 Productos
                    </h2>
                    <p>Por ingresos (30 días).</p>
                  </div>
                </div>
                <div className="card-body">
                  <ColumnChart
                    items={(charts?.top_productos ?? []).map((p) => ({ label: p.nombre, valor: Number(p.ingresos || 0) }))}
                    formato={(n) => `Bs. ${fmt(n)}`}
                  />
                </div>
              </article>

              {/* Empleados destacados */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>groups</span>
                      Empleados destacados
                    </h2>
                    <p>Ventas (30 días).</p>
                  </div>
                </div>
                <div className="card-body">
                  <ColumnChart
                    items={(charts?.top_empleados ?? []).map((e) => ({ label: e.nombre, valor: Number(e.total || 0) }))}
                    formato={(n) => `Bs. ${fmt(n)}`}
                  />
                </div>
              </article>

              {/* Métodos de pago */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>payments</span>
                      Métodos de pago
                    </h2>
                    <p>Últimos 30 días.</p>
                  </div>
                </div>
                <div className="card-body">
                  <DonutMetric data={(charts?.metodos_pago ?? []).map((m) => ({ label: etiquetaPago(m.metodo_pago), valor: Number(m.total || 0) }))} formato={(n) => `Bs. ${fmt(n)}`} />
                </div>
              </article>

              {/* Stock por categoría */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>inventory_2</span>
                      Stock vendible por categoría
                    </h2>
                  </div>
                </div>
                <div className="card-body">
                  <ColumnChart
                    items={(charts?.stock_por_categoria ?? []).map((c) => ({ label: c.categoria, valor: Number(c.stock_vendible || 0) }))}
                    formato={(n) => `${fmtInt(n)} unds`}
                  />
                </div>
              </article>

              {/* Alertas de Inventario */}
              <article className="card">
                <div className="card-head">
                  <div>
                    <h2>
                      <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>warning</span>
                      Alertas de stock
                    </h2>
                    <p>Bajo stock o próximos a vencer.</p>
                  </div>
                  <span className="badge" style={{ background: data.kpis.alertas_criticas > 0 ? '#fee2e2' : '#dcfce7', color: data.kpis.alertas_criticas > 0 ? '#991b1b' : '#15803d' }}>
                    {data.kpis.alertas_criticas} críticas / {data.kpis.alertas_advertencia} avisos
                  </span>
                </div>
                <div className="card-scroll">
                  {data.alertas_inventario.length === 0 ? (
                    <div className="empty-ok">
                      <span className="material-icons" style={{ fontSize: 32 }}>check_circle</span>
                      <p>Inventario saludable</p>
                    </div>
                  ) : (
                    data.alertas_inventario.map((a) => (
                      <div key={a.id_producto} className="alert-item" style={{ borderLeft: `4px solid ${a.stock_vendible === 0 ? '#ef4444' : '#f59e0b'}` }}>
                        <div className="alert-item__row">
                          <div className="alert-item__info">
                            <b>{a.nombre}</b>
                            <small>{a.categoria || 'Sin categoría'}</small>
                          </div>
                          <div className="alert-item__meta">
                            <span style={{ color: a.stock_vendible === 0 ? '#ef4444' : '#f59e0b' }}>
                              Stock: {a.stock_vendible}
                            </span>
                            {a.vence_en && (
                              <div className="alert-item__vence">
                                <span className="material-icons" style={{ fontSize: 12, verticalAlign: 'middle' }}>schedule</span>
                                Vence: {parseFecha(a.vence_en).toLocaleDateString('es-BO')}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </article>
            </section>

            {/* Tablas de detalle */}
            <section className="dashboard-grid" style={{ marginTop: 24 }}>
              <article className="card card--wide">
                <div className="card-head">
                  <h2>
                    <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>table_chart</span>
                    Productos más vendidos
                  </h2>
                </div>
                <div className="table-wrapper">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead><tr style={{ background: '#f5f1eb' }}>
                      <th style={{ padding: '10px', textAlign: 'left' }}>Producto</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Unidades</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Ingresos</th>
                    </tr></thead>
                    <tbody>
                      {data.productos_mas_vendidos.slice(0, 10).map((p) => (
                        <tr key={p.id_producto} style={{ borderBottom: '1px solid #f0ece5' }}>
                          <td style={{ padding: '10px' }}>{p.nombre}</td>
                          <td style={{ padding: '10px', textAlign: 'right' }}>{fmtInt(p.unidades)}</td>
                          <td style={{ padding: '10px', textAlign: 'right' }}>Bs. {fmt(p.ingresos)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>

              <article className="card card--wide">
                <div className="card-head">
                  <h2>
                    <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>people</span>
                    Clientes más frecuentes
                  </h2>
                </div>
                <div className="table-wrapper">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead><tr style={{ background: '#f5f1eb' }}>
                      <th style={{ padding: '10px', textAlign: 'left' }}>Cliente</th>
                      <th style={{ padding: '10px', textAlign: 'center' }}>Compras</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Total</th>
                      <th style={{ padding: '10px', textAlign: 'center' }}>Puntos</th>
                    </tr></thead>
                    <tbody>
                      {data.clientes_fieles.slice(0, 10).map((c) => (
                        <tr key={c.id_cliente} style={{ borderBottom: '1px solid #f0ece5' }}>
                          <td style={{ padding: '10px' }}>{c.nombre}</td>
                          <td style={{ padding: '10px', textAlign: 'center' }}>{fmtInt(c.compras)}</td>
                          <td style={{ padding: '10px', textAlign: 'right' }}>Bs. {fmt(c.total)}</td>
                          <td style={{ padding: '10px', textAlign: 'center' }}>
                            <span className="puntos-chip">
                              <span className="material-icons" style={{ fontSize: 13 }}>stars</span>
                              {fmtInt(c.puntos_fidelidad)} pts
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>

              <article className="card card--wide">
                <div className="card-head">
                  <h2>
                    <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle', marginRight: 6 }}>query_stats</span>
                    Rentabilidad para reabastecimiento (90 días)
                  </h2>
                </div>
                <div className="table-wrapper">
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead><tr style={{ background: '#f5f1eb' }}>
                      <th style={{ padding: '10px', textAlign: 'left' }}>Producto</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Unidades</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Margen unit.</th>
                      <th style={{ padding: '10px', textAlign: 'right' }}>Margen total</th>
                    </tr></thead>
                    <tbody>
                      {data.rentabilidad_reabastecimiento.slice(0, 10).map((p) => (
                        <tr key={p.id_producto} style={{ borderBottom: '1px solid #f0ece5' }}>
                          <td style={{ padding: '10px' }}>{p.nombre}</td>
                          <td style={{ padding: '10px', textAlign: 'right' }}>{fmtInt(p.unidades)}</td>
                          <td style={{ padding: '10px', textAlign: 'right' }}>Bs. {fmt(p.margen_unitario)}</td>
                          <td style={{ padding: '10px', textAlign: 'right', color: '#15803d', fontWeight: 600 }}>Bs. {fmt(p.margen_total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </article>
            </section>
          </>
        )}
      </div>
    </AppLayout>
  )
}

async function esperarDocumentoImprimible(printWindow: Window) {
  const images = Array.from(printWindow.document.images)
  await Promise.all(images.map((image) => {
    if (image.complete) return image.decode?.().catch(() => undefined)
    return new Promise<void>((resolve) => {
      image.addEventListener('load', () => resolve(), { once: true })
      image.addEventListener('error', () => resolve(), { once: true })
    })
  }))
  if (printWindow.document.fonts?.ready) await printWindow.document.fonts.ready
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

/**
 * Interpreta una fecha ISO `YYYY-MM-DD` como fecha LOCAL. `new Date('YYYY-MM-DD')`
 * la interpreta como UTC y en zonas negativas (Bolivia, UTC-4) muestra el día
 * anterior; este helper evita ese desfase.
 */
function parseFecha(fecha: string): Date {
  const [y, m, d] = fecha.split('-').map(Number)
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1)
}

function currentMonthValue() {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/La_Paz', year: 'numeric', month: '2-digit',
  }).formatToParts(now)
  const year = parts.find((part) => part.type === 'year')?.value ?? String(now.getFullYear())
  const month = parts.find((part) => part.type === 'month')?.value ?? String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function escaparHtml(value: unknown) {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }
  return String(value ?? '').replace(/[&<>"']/g, (char) => entities[char] ?? char)
}

function etiquetaMes(value: string) {
  const [year, month] = value.slice(0, 7).split('-').map(Number)
  return new Date(year ?? 2000, (month ?? 1) - 1, 1).toLocaleDateString('es-BO', { month: 'long', year: 'numeric' })
}

function svgIngresosPorMes(rows: MonthlyReport['meses']) {
  const width = 760
  const height = 270
  const left = 58
  const right = 20
  const top = 18
  const bottom = 56
  const chartWidth = width - left - right
  const chartHeight = height - top - bottom
  const values = rows.map((row) => Number(row.ingresos || 0))
  const max = Math.max(...values, 1)
  const point = (value: number, index: number) => ({
    x: left + (rows.length < 2 ? chartWidth / 2 : index * chartWidth / (rows.length - 1)),
    y: top + chartHeight - (value / max) * chartHeight,
  })
  const points = values.map(point)
  const line = points.map((item, index) => `${index ? 'L' : 'M'}${item.x.toFixed(1)},${item.y.toFixed(1)}`).join(' ')
  const area = points.length ? `${line} L${points[points.length - 1].x.toFixed(1)},${(top + chartHeight).toFixed(1)} L${points[0].x.toFixed(1)},${(top + chartHeight).toFixed(1)} Z` : ''
  const grid = [0, 0.25, 0.5, 0.75, 1].map((fraction) => {
    const y = top + chartHeight - fraction * chartHeight
    const amount = (max * fraction).toLocaleString('es-BO', { maximumFractionDigits: 0 })
    return `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="#e8e1d8"/><text x="${left - 8}" y="${y + 3}" text-anchor="end" fill="#706b66" font-size="10">${escaparHtml(amount)}</text>`
  }).join('')
  const labelStep = Math.max(1, Math.ceil(rows.length / 8))
  const labels = rows.map((row, index) => index % labelStep === 0 || index === rows.length - 1
    ? `<text x="${points[index]?.x ?? left}" y="${height - 20}" text-anchor="middle" fill="#57534e" font-size="10">${escaparHtml(new Date(`${row.mes.slice(0, 7)}-01T12:00:00`).toLocaleDateString('es-BO', { month: 'short', year: '2-digit' }))}</text>`
    : '').join('')
  const dots = points.map((item) => `<circle cx="${item.x}" cy="${item.y}" r="3.5" fill="#ff6255" stroke="#fff" stroke-width="2"/>`).join('')
  return `<svg class="report-svg" role="img" aria-label="Ingresos por mes" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><title>Ingresos por mes</title><defs><linearGradient id="reportArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#ff6255" stop-opacity=".28"/><stop offset="100%" stop-color="#ff6255" stop-opacity=".02"/></linearGradient></defs>${grid}${area ? `<path d="${area}" fill="url(#reportArea)"/>` : ''}${line ? `<path d="${line}" fill="none" stroke="#ff6255" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}${dots}${labels}</svg>`
}

function svgVentasPorMes(rows: MonthlyReport['meses']) {
  const width = 620
  const height = 230
  const left = 38
  const right = 12
  const top = 16
  const bottom = 48
  const chartHeight = height - top - bottom
  const values = rows.map((row) => Number(row.ventas || 0))
  const max = Math.max(...values, 1)
  const slot = (width - left - right) / Math.max(rows.length, 1)
  const barWidth = Math.max(3, Math.min(25, slot * 0.58))
  const bars = rows.map((row, index) => {
    const value = Number(row.ventas || 0)
    const barHeight = value ? Math.max(2, value / max * chartHeight) : 0
    const x = left + index * slot + (slot - barWidth) / 2
    const y = top + chartHeight - barHeight
    const labelStep = Math.max(1, Math.ceil(rows.length / 8))
    const label = index % labelStep === 0 || index === rows.length - 1
      ? `<text x="${x + barWidth / 2}" y="${height - 16}" text-anchor="middle" fill="#57534e" font-size="9">${escaparHtml(new Date(`${row.mes.slice(0, 7)}-01T12:00:00`).toLocaleDateString('es-BO', { month: 'short', year: '2-digit' }))}</text>`
      : ''
    return `${value ? `<rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="3" fill="#ff6255"/>` : ''}${label}`
  }).join('')
  return `<svg class="report-svg" role="img" aria-label="Cantidad de ventas por mes" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><title>Ventas por mes</title><line x1="${left}" x2="${width - right}" y1="${top + chartHeight}" y2="${top + chartHeight}" stroke="#d8d1c8"/>${bars}</svg>`
}

function svgPastelProductos(products: MonthlyReport['productos_top']) {
  if (!products.length || products.every((product) => Number(product.ingresos || 0) <= 0)) {
    return '<p class="empty">No hay productos vendidos en el periodo.</p>'
  }
  const colors = ['#ff6255', '#e9a23b', '#4f9d78', '#6c8fd1', '#9b76b8', '#e767a1', '#39a7a2', '#a0a83e', '#7b8794', '#e07b39']
  const total = products.reduce((sum, product) => sum + Number(product.ingresos || 0), 0)
  const circumference = 2 * Math.PI * 54
  let offset = 0
  const slices = products.map((product, index) => {
    const value = Math.max(0, Number(product.ingresos || 0))
    const length = total ? value / total * circumference : 0
    const slice = `<circle cx="92" cy="92" r="54" fill="none" stroke="${colors[index % colors.length]}" stroke-width="28" stroke-dasharray="${length} ${circumference - length}" stroke-dashoffset="-${offset}" transform="rotate(-90 92 92)"/>`
    offset += length
    return slice
  }).join('')
  const legend = products.map((product, index) => {
    const share = total ? Number(product.ingresos || 0) / total * 100 : 0
    return `<li><i style="background:${colors[index % colors.length]}"></i><span>${escaparHtml(product.nombre)}</span><b>${share.toFixed(1)}%</b></li>`
  }).join('')
  return `<div class="pie-wrap"><svg class="pie-svg" role="img" aria-label="Participación de ingresos por producto" viewBox="0 0 184 184" xmlns="http://www.w3.org/2000/svg"><title>Participación de ingresos por producto</title><circle cx="92" cy="92" r="54" fill="none" stroke="#eee7df" stroke-width="28"/>${slices}<circle cx="92" cy="92" r="36" fill="#fff"/><text x="92" y="89" text-anchor="middle" fill="#292524" font-size="11" font-weight="700">TOP</text><text x="92" y="105" text-anchor="middle" fill="#706b66" font-size="10">productos</text></svg><ul class="pie-legend">${legend}</ul></div>`
}

function crearHtmlReporte(report: MonthlyReport, logo: string) {
  const [startYear, startMonth] = report.desde.split('-').map(Number)
  const byMonth = new Map(report.meses.map((item) => [item.mes.slice(0, 7), item]))
  const rows: Array<{ mes: string; ventas: number; ingresos: number; clientes: number }> = []
  let year = startYear ?? 2000
  let month = startMonth ?? 1
  const lastKey = report.hasta
  while (`${year}-${String(month).padStart(2, '0')}` <= lastKey) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    rows.push(byMonth.get(key) ?? { mes: `${key}-01`, ventas: 0, ingresos: 0, clientes: 0 })
    month += 1
    if (month > 12) { month = 1; year += 1 }
  }
  const ingresosTotal = rows.reduce((sum, item) => sum + Number(item.ingresos || 0), 0)
  const ventasTotal = rows.reduce((sum, item) => sum + Number(item.ventas || 0), 0)
  const ticketPromedio = ventasTotal ? ingresosTotal / ventasTotal : 0
  const periodo = `${etiquetaMes(report.desde)} - ${etiquetaMes(report.hasta)}`
  const dinero = (value: number) => `Bs. ${Number(value || 0).toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const tablaMeses = rows.map((item) => `<tr><td>${escaparHtml(etiquetaMes(item.mes))}</td><td>${item.ventas}</td><td>${dinero(item.ingresos)}</td><td>${item.clientes}</td></tr>`).join('')
  const creado = new Date().toLocaleString('es-BO', { dateStyle: 'long', timeStyle: 'short' })
  const graficoIngresos = svgIngresosPorMes(rows)
  const graficoVentas = svgVentasPorMes(rows)
  const graficoPastel = svgPastelProductos(report.productos_top)
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>REPORTES DE ${escaparHtml(periodo)}</title>
    <style>
      *{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;color:#292524;margin:0;padding:32px;background:#fff}
      .head{display:flex;align-items:center;gap:18px;border-bottom:3px solid #ff6255;padding-bottom:18px}.head img{width:72px;height:72px;object-fit:contain}
      .brand{font-size:16px;font-weight:700;color:#292524}.brand small{display:block;color:#706b66;font-weight:500}
      h1{font-size:23px;letter-spacing:.6px;margin:8px 0;color:#292524;text-transform:uppercase}.period{font-size:13px;color:#706b66;text-transform:capitalize}
      .summary{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:22px 0}.card{border:1px solid #e8e1d8;border-radius:10px;padding:14px;background:#fffaf5}
      .card small{display:block;text-transform:uppercase;letter-spacing:.7px;color:#706b66;font-size:10px;font-weight:700}.card strong{display:block;margin-top:6px;font-size:20px;color:#ff6255}
      h2{font-size:15px;margin:24px 0 12px}.chart-card{border:1px solid #eee7df;border-radius:10px;padding:10px;background:#fff}.report-svg{display:block;width:100%;height:auto;max-height:290px}.chart-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.pie-wrap{display:flex;align-items:center;gap:10px}.pie-svg{width:44%;max-width:184px;height:auto}.pie-legend{list-style:none;padding:0;margin:0;display:grid;gap:8px;min-width:0;flex:1}.pie-legend li{display:grid;grid-template-columns:10px minmax(0,1fr) auto;align-items:center;gap:6px;font-size:9px}.pie-legend li span{overflow-wrap:anywhere}.pie-legend i{width:9px;height:9px;border-radius:50%}.pie-legend b{font-size:9px;color:#57534e}.empty{font-size:12px;color:#706b66}
      table{width:100%;border-collapse:collapse;font-size:11px;margin-top:12px}th,td{padding:9px 8px;border-bottom:1px solid #eee7df;text-align:right}th:first-child,td:first-child{text-align:left}th{background:#f7f4ef;color:#57534e}
      footer{margin-top:25px;padding-top:10px;border-top:1px solid #eee7df;color:#706b66;font-size:9px;display:flex;justify-content:space-between}
      @page{size:A4;margin:14mm}@media print{body{padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.chart-card,.summary,.pie-wrap,table{break-inside:avoid}.report-svg{max-height:none}}
    </style></head><body><header class="head"><img src="${escaparHtml(logo)}" alt="Bolivia Fitness"><div><div class="brand">Bolivia<small>Fitness</small></div><h1>REPORTES DE ${escaparHtml(periodo)}</h1><div class="period">Resumen mensual · ${rows.length} meses</div></div></header>
    <section class="summary"><div class="card"><small>Ingresos del periodo</small><strong>${dinero(ingresosTotal)}</strong></div><div class="card"><small>Ventas registradas</small><strong>${ventasTotal.toLocaleString('es-BO')}</strong></div><div class="card"><small>Ticket promedio</small><strong>${dinero(ticketPromedio)}</strong></div></section>
    <h2>Tendencia de ingresos mensuales</h2><div class="chart-card">${graficoIngresos}</div>
    <div class="chart-grid"><section><h2>Ventas por mes</h2><div class="chart-card">${graficoVentas}</div></section><section><h2>Distribución de ingresos por producto</h2><div class="chart-card">${graficoPastel}</div></section></div>
    <h2>Detalle mensual</h2><table><thead><tr><th>Mes</th><th>Ventas</th><th>Ingresos</th><th>Clientes atendidos</th></tr></thead><tbody>${tablaMeses}</tbody></table>
    <footer><span>Bolivia Fitness · Reporte interno</span><span>Generado ${escaparHtml(creado)}</span></footer>
    </body></html>`
}

/** Devuelve las últimas `n` fechas (incluida hoy) en formato `YYYY-MM-DD`. */
function fechasUltimosDias(n: number): string[] {
  const out: string[] = []
  const hoy = new Date()
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - i)
    out.push(
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
    )
  }
  return out
}

function diaSemanaCorto(fecha: string): string {
  return parseFecha(fecha).toLocaleDateString('es-BO', { weekday: 'short' })
}

/** Gráfico de área (SVG) para la tendencia diaria de ingresos. */
function AreaChart({ data, color = '#e7675b' }: { data: Array<{ fecha: string; ingresos: number }>; color?: string }) {
  const w = 640
  const h = 200
  const padX = 12
  const padY = 18
  const valores = data.map((d) => Number(d.ingresos || 0))
  const max = Math.max(...valores, 1)
  const step = valores.length > 1 ? (w - padX * 2) / (valores.length - 1) : 0
  const puntos = valores.map((v, i) => [padX + i * step, h - padY - (v / max) * (h - padY * 2)] as const)
  const linea = puntos.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = puntos.length >= 2
    ? `${linea} L${puntos[puntos.length - 1][0].toFixed(1)},${h - padY} L${puntos[0][0].toFixed(1)},${h - padY} Z`
    : ''

  if (valores.length === 0) {
    return <div className="chart-empty">Sin ventas en los últimos 30 días.</div>
  }

  return (
    <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Tendencia de ingresos de 30 días" style={{ display: 'block', width: '100%', height: 'auto' }}>
      <defs>
        <linearGradient id="areaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.35" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line
          key={f}
          x1={0}
          x2={w}
          y1={h - padY - f * (h - padY * 2)}
          y2={h - padY - f * (h - padY * 2)}
          stroke="#eeeae4"
          strokeWidth="1"
        />
      ))}
      {area && <path d={area} fill="url(#areaGrad)" />}
      {linea && <path d={linea} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />}
      {puntos.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill={color} />
      ))}
    </svg>
  )
}

/** Barras verticales (p. ej. ingresos por día). */
function BarChart({ data }: { data: Array<{ etiqueta: string; valor: number }> }) {
  const max = Math.max(...data.map((d) => d.valor), 1)
  if (data.length === 0) {
    return <div className="chart-empty">Sin ventas en los últimos 7 días.</div>
  }
  return (
    <div className="chart">
      {data.map((d, i) => (
        <div
          key={i}
          className="bar"
          style={{ '--h': `${Math.max((d.valor / max) * 100, 4)}%` } as CSSProperties}
          title={`${d.etiqueta}: Bs. ${d.valor.toLocaleString('es-BO', { minimumFractionDigits: 2 })}`}
        >
          <span className="bar-label">{d.etiqueta}</span>
        </div>
      ))}
    </div>
  )
}

/** Columnas compactas para comparar categorías, productos y cantidades. */
function ColumnChart({ items, formato }: { items: Array<{ label: string; valor: number }>; formato?: (n: number) => string }) {
  if (items.length === 0) {
    return <div className="chart-empty">Sin datos en el período.</div>
  }
  const max = Math.max(...items.map((i) => i.valor), 1)
  return (
    <div className="metric-columns">
      {items.map((it, idx) => (
        <div key={`${idx}-${it.label}`} className="metric-column" title={`${it.label}: ${formato ? formato(it.valor) : it.valor}`}>
          <strong>{formato ? formato(it.valor) : it.valor}</strong>
          <div className="metric-column__track"><i style={{ height: `${Math.max((it.valor / max) * 100, 3)}%` }} /></div>
          <span>{it.label}</span>
        </div>
      ))}
    </div>
  )
}

/** Dona para mostrar la proporción entre métodos de pago. */
function DonutMetric({ data, formato }: { data: Array<{ label: string; valor: number }>; formato: (n: number) => string }) {
  const total = data.reduce((sum, item) => sum + item.valor, 0)
  if (!total) return <div className="chart-empty">Sin datos en el período.</div>
  const colors = ['#e7675b', '#e9a23b', '#4f9d78', '#6c8fd1', '#9b76b8']
  let acc = 0
  const stops = data.map((item, index) => {
    const from = (acc / total) * 100
    acc += item.valor
    return `${colors[index % colors.length]} ${from}% ${(acc / total) * 100}%`
  }).join(', ')
  return <div className="donut-wrap"><div className="donut" style={{ background: `conic-gradient(${stops})` }}><div className="donut__hole"><strong>{formato(total)}</strong><small>total</small></div></div><ul className="donut__legend">{data.map((item, index) => <li key={item.label}><span className="donut__dot" style={{ background: colors[index % colors.length] }} /><span className="donut__estado">{item.label}</span><b>{formato(item.valor)}</b></li>)}</ul></div>
}

/** Dona (conic-gradient) con leyenda. */
function Donut({ data }: { data: Array<{ estado: string; cantidad: number }> }) {
  const total = data.reduce((s, d) => s + Number(d.cantidad || 0), 0)
  if (total === 0) {
    return <div className="chart-empty">Aún no hay reservas registradas.</div>
  }
  let acc = 0
  const stops = data
    .map((d) => {
      const desde = (acc / total) * 100
      acc += Number(d.cantidad || 0)
      return `${ESTADO_RESERVA_COLOR[d.estado] ?? '#c7c0b6'} ${desde}% ${(acc / total) * 100}%`
    })
    .join(', ')
  return (
    <div className="donut-wrap">
      <div className="donut" style={{ background: `conic-gradient(${stops})` }}>
        <div className="donut__hole">
          <strong>{total}</strong>
          <small>reservas</small>
        </div>
      </div>
      <ul className="donut__legend">
        {data.map((d) => (
          <li key={d.estado}>
            <span className="donut__dot" style={{ background: ESTADO_RESERVA_COLOR[d.estado] ?? '#c7c0b6' }} />
            <span className="donut__estado">{ESTADO_RESERVA_LABEL[d.estado] ?? d.estado}</span>
            <b>{d.cantidad}</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
