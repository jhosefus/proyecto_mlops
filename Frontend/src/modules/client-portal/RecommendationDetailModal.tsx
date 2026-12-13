import { useState } from 'react'
import { resolveImageUrl, type RecommendedProduct } from '../../api/api'
import { recommendationsApi } from '../../api/api'
import { Modal } from '../common/Modal'
import { productBenefits } from './recommendationBenefits'

type RecommendationDetailModalProps = {
  product: RecommendedProduct
  /** Porcentaje de descuento por fidelidad disponible (0 si no aplica). */
  discount?: number
  disabled?: boolean
  onClose: () => void
  onReserve: (product: RecommendedProduct) => void
  onDismiss?: (productId: number) => void
}

/**
 * Detalle de un producto recomendado: imagen, beneficios cortos, precio y un
 * botón de reserva visible. Es la vista que se abre al tocar una tarjeta.
 */
export function RecommendationDetailModal({
  product,
  discount = 0,
  disabled = false,
  onClose,
  onReserve,
  onDismiss,
}: RecommendationDetailModalProps) {
  const [feedback, setFeedback] = useState<'si' | 'no' | null>(null)
  const [sendingFeedback, setSendingFeedback] = useState(false)
  const [feedbackError, setFeedbackError] = useState('')
  const img = resolveImageUrl(product.url_imagen)
  const price = Number(product.precio)
  const discounted = discount > 0 ? price * (1 - discount / 100) : price
  const benefits = productBenefits(product)

  return (
    <Modal onClose={onClose} maxWidth={900} className="modal--recommendation" ariaLabel={`Detalle de ${product.nombre}`}>
      <div className="product-detail">
        <div className="product-detail__media">
          {img ? (
            <img src={img} alt={product.nombre} />
          ) : (
            <span className="material-icons" aria-hidden="true">medication</span>
          )}
          <span className="match-badge product-detail__badge">
            {product.categoria_tecnica || product.categoria || 'Recomendado'}
          </span>
        </div>

        <div className="product-detail__body">
          <h2>{product.nombre}</h2>
          <p className="product-detail__category">{product.categoria}</p>

          <div className="product-detail__meta">
            <span className="product-detail__rating">
              <span className="material-icons" aria-hidden="true">star</span>
              {Number(product.avg_rating || 0).toFixed(1)}
            </span>
            <span className="product-detail__available">
              <span className="material-icons" aria-hidden="true">check_circle</span>
              Disponible hoy
            </span>
          </div>

          <div className="product-detail__benefits">
            {benefits.map((benefit) => (
              <article key={benefit.title} className="product-benefit">
                <span className="material-icons" aria-hidden="true">{benefit.icon}</span>
                <b>{benefit.title}</b>
                <small>{benefit.text}</small>
              </article>
            ))}
          </div>

          <div className="product-detail__price-row">
            <div>
              <span className="product-detail__price-label">
                {discount > 0 ? 'Precio con tu descuento' : 'Precio'}
              </span>
              {discount > 0 ? (
                <div className="product-detail__price">
                  <strong>Bs. {discounted.toFixed(2)}</strong>
                  <span className="product-detail__price-old">Bs. {price.toFixed(2)}</span>
                  <span className="product-detail__discount">-{discount}%</span>
                </div>
              ) : (
                <div className="product-detail__price">
                  <strong>Bs. {price.toFixed(2)}</strong>
                </div>
              )}
              <small className="product-detail__points">
                +{product.puntos_por_unidad ?? 5} puntos por unidad
              </small>
            </div>
          </div>

          <section className="product-detail__feedback" aria-label="Opinión sobre la recomendación">
            <p><strong>¿Te sirvió esta información?</strong></p>
            {feedback ? (
              <p role="status">
                {feedback === 'si'
                  ? '¡Gracias! Esta información nos ayuda a mejorar el contenido que te recomendamos.'
                  : '¡Gracias! Esta información nos ayuda a mejorar el contenido que te recomendamos.'}
              </p>
            ) : (
              <div className="product-detail__feedback-actions">
                <button type="button" className="btn secondary" disabled={sendingFeedback} onClick={() => void submitFeedback(true)}>
                  Sí, me sirvió
                </button>
                <button type="button" className="btn secondary" disabled={sendingFeedback} onClick={() => void submitFeedback(false)}>
                  No
                </button>
              </div>
            )}
            {feedbackError && <small role="alert">{feedbackError}</small>}
          </section>

          <button
            type="button"
            className="btn primary product-detail__cta"
            onClick={() => {
              onReserve(product)
              onClose()
            }}
            disabled={disabled}
          >
            <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle' }}>add_shopping_cart</span>
            &nbsp;{disabled ? 'Termina tu reserva actual' : 'Reservar este producto'}
          </button>
          <p className="product-detail__note">
            Se agrega a tu reserva. Podrás ajustar la cantidad antes de confirmar.
          </p>
        </div>
      </div>
    </Modal>
  )

  async function submitFeedback(util: boolean) {
    setSendingFeedback(true)
    setFeedbackError('')
    try {
      await recommendationsApi.feedback(product.id_producto, util)
      setFeedback(util ? 'si' : 'no')
      if (!util) onDismiss?.(product.id_producto)
    } catch {
      setFeedbackError('No se pudo guardar tu respuesta. Puedes reservar y volver a intentarlo después.')
    } finally {
      setSendingFeedback(false)
    }
  }
}
