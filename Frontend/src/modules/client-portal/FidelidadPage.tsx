import { useCallback, useEffect, useState } from 'react'
import {
  loyaltyApi,
  profileApi,
  recommendationsApi,
  resolveImageUrl,
  type CartRecommendation,
  type LoyaltySummary,
  type MyProfile,
  type ObjetivoFisico,
  type RecommendedProduct,
} from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'
import { Alert } from '../common/Modal'
import { useAuth } from '../auth/AuthContext'
import { useCart } from '../cart/CartContext'
import { AppLayout } from '../layout/AppLayout'
import { RecommendationDetailModal } from './RecommendationDetailModal'
import { productBenefits } from './recommendationBenefits'

/** Consejo base según el objetivo de entrenamiento declarado por el cliente. */
const CONSEJO_OBJETIVO: Record<ObjetivoFisico, { icon: string; titulo: string; texto: string }> = {
  hipertrofia: {
    icon: 'fitness_center',
    titulo: 'Ganar masa muscular',
    texto: 'Mantén proteína y creatina constantes para acompañar el crecimiento muscular.',
  },
  deficit_calorico: {
    icon: 'monitor_weight',
    titulo: 'Perder grasa',
    texto: 'Combina proteína de calidad con opciones bajas en azúcar para cuidar tu músculo.',
  },
  rendimiento_energia: {
    icon: 'bolt',
    titulo: 'Rendimiento y energía',
    texto: 'Los carbohidratos rápidos y los pre-entrenos (si toleras cafeína) ayudan en sesiones intensas.',
  },
  recuperacion_muscular_articular: {
    icon: 'healing',
    titulo: 'Recuperación',
    texto: 'Colágeno, omega-3 y aminoácidos ayudan a recuperarte si los tomas con constancia.',
  },
}

/** Aviso de alimentación derivado del perfil del cliente. */
function avisosPerfil(profile: MyProfile | null): Array<{ icon: string; titulo: string; texto: string }> {
  if (!profile) return []
  const avisos: Array<{ icon: string; titulo: string; texto: string }> = []
  if (profile.sensibilidad_cafeina) {
    avisos.push({ icon: 'coffee', titulo: 'Cuida la cafeína', texto: 'Evita pre-entrenos estimulantes; prioriza fórmulas sin cafeína o con dosis bajas.' })
  }
  if (profile.intolerancia_lactosa) {
    avisos.push({ icon: 'water_drop', titulo: 'Proteína sin lactosa', texto: 'Elige proteína aislada o de origen vegetal para evitar molestias digestivas.' })
  }
  if (profile.diabetes || profile.restriccion_azucar) {
    avisos.push({ icon: 'no_food', titulo: 'Bajo en azúcar', texto: 'Prefiere versiones sin azúcar añadida y revisa los carbohidratos por porción.' })
  }
  if (profile.celiaquia) {
    avisos.push({ icon: 'grass', titulo: 'Sin gluten', texto: 'Verifica que el producto esté certificado como libre de gluten.' })
  }
  if (profile.hipertension) {
    avisos.push({ icon: 'favorite', titulo: 'Cuida el sodio', texto: 'Revisa el aporte de sodio de las bebidas y electrolitos que consumes.' })
  }
  if (profile.vegano) {
    avisos.push({ icon: 'eco', titulo: 'Apto vegano', texto: 'Tus sugerencias se limitan a productos de origen 100% vegetal.' })
  } else if (profile.vegetariano) {
    avisos.push({ icon: 'eco', titulo: 'Apto vegetariano', texto: 'Tus sugerencias respetan tu dieta vegetariana.' })
  }
  if (profile.afeccion_renal || profile.afeccion_hepatica) {
    avisos.push({ icon: 'medical_services', titulo: 'Consulta médica', texto: 'Con tu condición, confirma con tu médico cualquier suplemento antes de empezar.' })
  }
  return avisos
}

/**
 * Página de fidelidad del cliente (rol 4).
 *
 * Reúne el estado del programa de puntos y las sugerencias personalizadas:
 * productos que encajan con su perfil y consejos cortos para aprovecharlos.
 */
export function FidelidadPage() {
  const { user } = useAuth()
  const [rec, setRec] = useState<CartRecommendation | null>(null)
  const [loyalty, setLoyalty] = useState<LoyaltySummary | null>(null)
  const [profile, setProfile] = useState<MyProfile | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const cargar = useCallback(async () => {
    setLoading(true)
    setError('')
    const [recRes, loyaltyRes, profileRes] = await Promise.allSettled([
      recommendationsApi.forMe(),
      loyaltyApi.myPoints(),
      profileApi.get(),
    ])
    if (recRes.status === 'fulfilled') setRec(recRes.value.data)
    if (loyaltyRes.status === 'fulfilled') setLoyalty(loyaltyRes.value.data)
    if (profileRes.status === 'fulfilled') setProfile(profileRes.value.data)
    if (loyaltyRes.status === 'rejected') {
      setError(getFriendlyErrorMessage(loyaltyRes.reason, 'No fue posible cargar tu estado de fidelidad.'))
    }
    setLoading(false)
  }, [])

  useEffect(() => { cargar() }, [cargar])

  const avisos = avisosPerfil(profile)

  return (
    <AppLayout>
      <div className="page">
        <section className="hero client-hero">
          <span className="eyebrow">
            <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>card_giftcard</span>
            &nbsp;PORTAL DEL CLIENTE
          </span>
          <h1>Mi Fidelidad</h1>
          <p>
            Hola {user?.nombre || user?.email.split('@')[0]}, aquí ves tus puntos y los productos elegidos
            para tu perfil. Canjéalos y aprovecha mejor cada compra.
          </p>
        </section>

        {loading && (
          <div className="card" style={{ padding: 28, textAlign: 'center', marginTop: 24 }}>
            Cargando tus puntos y recomendaciones…
          </div>
        )}

        {error && (
          <Alert kind="error" className="modal-alert" >
            {error}
            <div style={{ marginTop: 10 }}>
              <button className="btn" onClick={cargar}>Reintentar</button>
            </div>
          </Alert>
        )}

        {!loading && loyalty && (
          <section style={{ marginTop: 24 }}>
            <PuntosCard loyalty={loyalty} />
          </section>
        )}

        {!loading && rec && (
          <section style={{ marginTop: 32 }}>
            <SectionHead
              icon="auto_awesome"
              title="Tu sección de hoy"
              subtitle="Elegidos para ti según tus recomendaciones, agrupados por categoría. Toca un producto para ver sus detalles y reservarlo."
            />
            <ResumenRecomendacion rec={rec} />
            <ProductosInteres
              rec={rec}
              descuento={loyalty?.descuento_disponible ?? 0}
              onDismiss={(productId) => setRec((current) => current ? {
                ...current,
                productos: current.productos.filter((item) => item.id_producto !== productId),
              } : current)}
            />
          </section>
        )}

        {!loading && (loyalty || rec || avisos.length > 0) && (
          <section style={{ marginTop: 32 }}>
            <SectionHead
              icon="tips_and_updates"
              title="Consejos para tu próxima compra"
              subtitle="Ideas cortas para aprovechar tus puntos y tu entrenamiento."
            />
            <RecomendacionesFuturo
              loyalty={loyalty}
              profile={profile}
              avisos={avisos}
              rec={rec}
            />
          </section>
        )}

        {!loading && (
          <button className="btn" style={{ marginTop: 28 }} onClick={cargar}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle' }}>refresh</span>
            &nbsp;Actualizar
          </button>
        )}
      </div>
    </AppLayout>
  )
}

function SectionHead({ icon, title, subtitle }: { icon: string; title: string; subtitle?: string }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="material-icons" style={{ color: '#ff6255' }}>{icon}</span>
        {title}
      </h2>
      {subtitle && <p style={{ margin: '4px 0 0', color: '#6d6863', fontSize: 13 }}>{subtitle}</p>}
    </div>
  )
}

/** Tarjeta principal con el saldo, el progreso y los tramos alcanzables. */
function PuntosCard({ loyalty }: { loyalty: LoyaltySummary }) {
  const tramos = [
    { puntos: 100, porcentaje: 10 },
    { puntos: 200, porcentaje: 20 },
    { puntos: 300, porcentaje: 30 },
  ]
  const pct = Math.min(100, Math.round((loyalty.puntos_fidelidad / loyalty.max_puntos) * 100))
  const falta = loyalty.max_puntos - loyalty.puntos_fidelidad

  return (
    <article className="card loyalty-points">
      <div className="loyalty-points__main">
        <div className="loyalty-points__value">
          <span className="material-icons" style={{ fontSize: 30, color: '#d97706' }}>workspace_premium</span>
          <strong>{loyalty.puntos_fidelidad}</strong>
          <small>de {loyalty.max_puntos} puntos</small>
        </div>
        <div className="loyalty-points__info">
          <b>
            {loyalty.descuento_disponible > 0
              ? `Puedes canjear ${loyalty.descuento_disponible * 10} puntos por un ${loyalty.descuento_disponible}% de descuento`
              : 'Aún no alcanzas un tramo para canjear'}
          </b>
          <p>
            {loyalty.siguiente_tramo
              ? `Te faltan ${loyalty.siguiente_tramo.puntos_faltantes} puntos para el ${loyalty.siguiente_tramo.porcentaje}% de descuento.`
              : 'Ya desbloqueaste el descuento máximo (30%).'}{' '}
            El canje se aplica al registrar tu próxima compra.
          </p>
          <small style={{ color: '#6d6863' }}>
            Cada 100 puntos equivalen a un 10% (hasta 30%) · Tope de {loyalty.max_puntos} puntos
            {falta > 0 ? ` · Te faltan ${falta} para el tope` : ''}
          </small>
        </div>
      </div>

      <div className="loyalty-progress" aria-hidden="true">
        <div className="loyalty-progress__bar" style={{ width: `${pct}%` }} />
      </div>

      <div className="loyalty-tiers">
        {tramos.map((t) => {
          const unlocked = loyalty.puntos_fidelidad >= t.puntos
          return (
            <div key={t.puntos} className={`loyalty-tier ${unlocked ? 'is-unlocked' : 'is-locked'}`}>
              <span className="material-icons">{unlocked ? 'check_circle' : 'lock'}</span>
              <b>{t.porcentaje}%</b>
              <small>{t.puntos} pts</small>
            </div>
          )
        })}
      </div>
    </article>
  )
}

/** Rejilla de productos sugeridos. Cada tarjeta abre el detalle del producto. */
function ProductosInteres({ rec, descuento, onDismiss }: {
  rec: CartRecommendation
  descuento: number
  onDismiss: (productId: number) => void
}) {
  const cart = useCart()
  const [detail, setDetail] = useState<RecommendedProduct | null>(null)

  if (rec.productos.length === 0) {
    return (
      <div className="card" style={{ padding: 24, textAlign: 'center', color: '#77716c' }}>
        {rec.categoria
          ? <>No hay productos disponibles en <b>{rec.categoria_nombre}</b> ni en categorías compatibles ahora mismo. Vuelve pronto o consulta con ventas.</>
          : 'No encontramos una categoría compatible con tus restricciones. Actualiza tu perfil o consulta con el personal.'}
      </div>
    )
  }

  const reserve = (product: RecommendedProduct) => {
    cart.add({
      id_producto: product.id_producto,
      nombre: product.nombre,
      precio: Number(product.precio),
      url_imagen: product.url_imagen,
    })
  }
  const categoryGroups = [...rec.productos.reduce((groups, product) => {
    const category = product.categoria?.trim() || 'Otros productos'
    groups.set(category, [...(groups.get(category) ?? []), product])
    return groups
  }, new Map<string, RecommendedProduct[]>())]

  return (
    <>
      <div className="recommendation-category-list">
        {categoryGroups.map(([category, products]) => (
          <section className="recommendation-category" key={category}>
            <h3>{category}</h3>
            <div className="recommendations-grid">
              {products.map((p) => {
          const imgUrl = resolveImageUrl(p.url_imagen)
          const benefits = productBenefits(p).slice(0, 2)
          return (
            <article
              key={p.id_producto}
              className="card recommendation-card"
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <div style={{ width: 44, height: 44, borderRadius: 8, overflow: 'hidden', background: '#f5f1eb', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {imgUrl ? (
                    <img src={imgUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <span className="material-icons" style={{ fontSize: 22, color: '#c9bfae' }}>medication</span>
                  )}
                </div>
                <span className="match-badge">{p.categoria_tecnica || p.categoria}</span>
              </div>

              <h3 style={{ margin: '12px 0 6px', fontSize: 16 }}>{p.nombre}</h3>
              <p style={{ fontSize: 12, color: '#6d6863', margin: '0 0 10px' }}>{p.categoria}</p>

              <div className="recommendation-card__benefits">
                {benefits.map((benefit) => (
                  <span key={benefit.title} className="benefit-chip">
                    <span className="material-icons" aria-hidden="true">{benefit.icon}</span>
                    {benefit.title}
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid #f0eee8', paddingTop: 12 }}>
                <div>
                  {descuento > 0 ? (
                    <>
                      <span style={{ fontSize: 12, color: '#9ca3af', textDecoration: 'line-through', display: 'block' }}>
                        Bs. {Number(p.precio).toFixed(2)}
                      </span>
                      <strong style={{ fontSize: 15, color: '#15803d' }}>
                        Bs. {(Number(p.precio) * (1 - descuento / 100)).toFixed(2)}
                        <small style={{ color: '#15803d', fontWeight: 600 }}> (-{descuento}%)</small>
                      </strong>
                    </>
                  ) : (
                    <strong style={{ fontSize: 15, color: '#ff6255' }}>Bs. {Number(p.precio).toFixed(2)}</strong>
                  )}
                  <small style={{ display: 'block', fontSize: 11, color: '#d97706', fontWeight: 600 }}>
                    +{p.puntos_por_unidad ?? 5} pts / unidad
                  </small>
                </div>
                <span style={{ fontSize: 12, color: '#d97706', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <span className="material-icons" style={{ fontSize: 14 }}>star</span>
                  {Number(p.avg_rating || 0).toFixed(1)}
                </span>
              </div>

              <button
                type="button"
                className="btn primary recommendation-card__cta"
                onClick={(event) => {
                  event.stopPropagation()
                  setDetail(p)
                }}
              >
                Ver detalles y reservar
              </button>
            </article>
          )
              })}
            </div>
          </section>
        ))}
      </div>

      {detail && (
        <RecommendationDetailModal
          product={detail}
          discount={descuento}
          disabled={cart.remaining <= 0}
          onClose={() => setDetail(null)}
          onReserve={reserve}
          onDismiss={onDismiss}
        />
      )}
    </>
  )
}

/** Resumen corto de por qué la selección encaja con el cliente. */
function ResumenRecomendacion({ rec }: { rec: CartRecommendation }) {
  return (
    <article className="card recommendation-card" style={{ cursor: 'default' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <span className="material-icons" style={{ fontSize: 28, color: '#ff6255' }}>
          {rec.categoria ? 'verified_user' : 'health_and_safety'}
        </span>
        <span className="match-badge">{rec.categoria ? 'A tu medida' : 'Revisa tu perfil'}</span>
      </div>

      <h3 style={{ margin: '12px 0 6px', fontSize: 18 }}>
        {rec.categoria_nombre ?? 'Sin una categoría compatible'}
      </h3>

      <p style={{ fontSize: 13, color: '#6d6863', lineHeight: 1.5, margin: '0 0 14px' }}>
        {rec.categoria
          ? 'Revisamos tu perfil, tus restricciones y el stock disponible antes de mostrarte estos productos.'
          : 'Con las restricciones registradas no hay una categoría segura para recomendarte. Actualiza tu perfil o consulta con el personal.'}
      </p>

      {rec.restricciones_aplicadas.length > 0 && (
        <>
          <span className="product-detail__price-label">Ajustado a</span>
          <div className="rec-restriction-chips">
            {rec.restricciones_aplicadas.map((restriccion, index) => (
              <span key={index} className="rec-restriction-chip">{restriccion}</span>
            ))}
          </div>
        </>
      )}

      {rec.advertencias.map((adv, index) => (
        <Alert key={index} kind="error" className="modal-alert">
          {adv}
        </Alert>
      ))}
    </article>
  )
}

/** Consejos accionables: puntos, objetivo de entrenamiento y cuidados del perfil. */
function RecomendacionesFuturo({
  loyalty,
  profile,
  avisos,
  rec,
}: {
  loyalty: LoyaltySummary | null
  profile: MyProfile | null
  avisos: Array<{ icon: string; titulo: string; texto: string }>
  rec: CartRecommendation | null
}) {
  const tips: Array<{ icon: string; titulo: string; texto: string }> = []

  if (loyalty) {
    if (loyalty.siguiente_tramo) {
      const unidades = Math.max(1, Math.ceil(loyalty.siguiente_tramo.puntos_faltantes / 5))
      tips.push({
        icon: 'trending_up',
        titulo: `Te faltan ${loyalty.siguiente_tramo.puntos_faltantes} pts para el ${loyalty.siguiente_tramo.porcentaje}%`,
        texto: `Con unas ${unidades} unidades de un producto de 5 pts alcanzas tu siguiente descuento.`,
      })
    } else {
      tips.push({
        icon: 'emoji_events',
        titulo: 'Descuento máximo desbloqueado',
        texto: 'Ya puedes canjear hasta un 30% en tu próxima compra.',
      })
    }
  }

  const objetivo = profile?.objetivo
  if (objetivo) tips.push(CONSEJO_OBJETIVO[objetivo])

  if (rec && rec.categoria_nombre) {
    tips.push({
      icon: 'autorenew',
      titulo: `Reabastece ${rec.categoria_nombre}`,
      texto: 'Vuelve a reservar cuando estés por terminar tu frasco para no cortar el progreso.',
    })
  }

  tips.push(...avisos)

  if (tips.length === 0) {
    return (
      <div className="card" style={{ padding: 24, textAlign: 'center', color: '#77716c' }}>
        Completa tu perfil (objetivo y restricciones) para recibir consejos más personalizados.
      </div>
    )
  }

  return (
    <div className="future-grid">
      {tips.map((t, i) => (
        <article key={i} className="card future-card">
          <span className="material-icons future-card__icon">{t.icon}</span>
          <div>
            <b>{t.titulo}</b>
            <p>{t.texto}</p>
          </div>
        </article>
      ))}
    </div>
  )
}
