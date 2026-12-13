import { createPortal } from 'react-dom'
import { resolveImageUrl } from '../../api/api'
import { navigate } from '../navigation'
import { QuantityStepper } from '../common/QuantityStepper'
import { useCart } from './CartContext'

/**
 * El carrito solo se muestra después de abrirlo desde el botón de la barra superior.
 */
export function CartDrawer() {
  const cart = useCart()

  return createPortal((
    <>
      {cart.isOpen && (
        <div className="cart-overlay cart-overlay--open" role="dialog" aria-modal="true" aria-label="Carrito de reserva" onClick={cart.close}>
          <aside className="cart-drawer" onClick={(e) => e.stopPropagation()}>
            <header className="cart-drawer__head">
              <h2>
                <span className="material-icons" style={{ fontSize: 20, verticalAlign: 'middle' }}>shopping_cart</span>
                &nbsp;Mi reserva
              </h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={cart.close}
                title="Cerrar"
                aria-label="Cerrar"
              >
                <span className="material-icons" style={{ fontSize: 18 }}>close</span>
              </button>
            </header>

            {cart.items.length > 0 && (
              <div className="cart-drawer__limit">
                <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle' }}>inventory_2</span>
                &nbsp;Puedes reservar <b>{cart.remaining}</b> producto{cart.remaining !== 1 ? 's' : ''} más
                <small>máx. {cart.maxUnits} por reserva</small>
              </div>
            )}

            {cart.items.length === 0 ? (
              <div className="cart-drawer__empty">
                <span className="material-icons" style={{ fontSize: 40, color: '#c9bfae' }}>remove_shopping_cart</span>
                <p>Tu carrito de reserva está vacío.</p>
                <button className="btn" onClick={() => { cart.close(); navigate('/catalogo') }}>
                  Ver catálogo
                </button>
              </div>
            ) : (
              <>
                <div className="cart-drawer__list">
                  {cart.items.map((item) => {
                    const img = resolveImageUrl(item.url_imagen ?? null)
                    return (
                      <div key={item.id_producto} className="cart-line">
                        <div className="cart-line__photo">
                          {img ? (
                            <img src={img} alt="" />
                          ) : (
                            <span className="material-icons" style={{ fontSize: 22, color: '#c9bfae' }}>medication</span>
                          )}
                        </div>
                        <div className="cart-line__info">
                          <strong>{item.nombre}</strong>
                          <small>Bs. {Number(item.precio).toFixed(2)} / unidad</small>
                          {item.stock != null && (
                            <small className="cart-line__stock">Stock máximo: {item.stock} uds.</small>
                          )}
                          <div className="cart-line__qty">
                            <QuantityStepper
                              size="sm"
                              min={1}
                              max={item.stock != null ? Math.min(item.stock, item.cantidad + cart.remaining) : item.cantidad + cart.remaining}
                              value={item.cantidad}
                              onChange={(value) => cart.setQuantity(item.id_producto, value)}
                              ariaLabel={`Cantidad de ${item.nombre}`}
                            />
                            <button
                              type="button"
                              className="qty-btn qty-btn--danger"
                              onClick={() => cart.remove(item.id_producto)}
                              aria-label="Eliminar del carrito"
                              title="Eliminar"
                            >
                              <span className="material-icons" style={{ fontSize: 16 }}>delete_outline</span>
                            </button>
                          </div>
                        </div>
                        <div className="cart-line__subtotal">
                          Bs. {(item.cantidad * item.precio).toFixed(2)}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {cart.error && (
                  <div className="login-error" role="alert" style={{ margin: '0 18px' }}>
                    <span className="error-icon" aria-hidden="true">
                      <span className="material-icons" style={{ fontSize: 18 }}>warning</span>
                    </span>
                    <div className="error-content">{cart.error}</div>
                  </div>
                )}

                <footer className="cart-drawer__foot">
                  <div className="cart-drawer__note">
                    <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>info</span>
                    &nbsp;Un empleado debe <b>aprobar</b> la reserva en 12 horas. Una vez aprobada tendrás <b>24 horas</b> para retirar los productos.
                  </div>
                  <div className="cart-drawer__total">
                    <span>{cart.count} unidad{cart.count !== 1 ? 'es' : ''}</span>
                    <strong>Bs. {cart.total.toFixed(2)}</strong>
                  </div>
                  <div className="cart-drawer__actions">
                    <button className="btn" onClick={cart.close} disabled={cart.submitting}>Seguir comprando</button>
                    <button className="btn primary" onClick={() => void cart.confirm()} disabled={cart.submitting}>
                      {cart.submitting ? 'Enviando…' : 'Confirmar reserva'}
                    </button>
                  </div>
                </footer>
              </>
            )}
          </aside>
        </div>
      )}

      {cart.lastReserva && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 460, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="modal-close-btn"
              onClick={cart.dismissReserva}
              title="Cerrar"
              aria-label="Cerrar"
            >
              <span className="material-icons" style={{ fontSize: 18 }}>close</span>
            </button>
            <span className="material-icons" style={{ fontSize: 52, color: '#22c55e' }}>check_circle</span>
            <h2 style={{ margin: '10px 0 4px' }}>¡Reserva registrada!</h2>
            <p style={{ color: '#6d6863', fontSize: 14 }}>
              Guarda tu código. Un empleado debe aprobar la solicitud antes de que puedas retirar.
            </p>
            <div className="cart-code">
              <small>CÓDIGO DE RESERVA</small>
              <strong>{cart.lastReserva.codigo_reserva}</strong>
            </div>
            <p style={{ fontSize: 13, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '10px 12px' }}>
              <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>schedule</span>
              &nbsp;La solicitud vence en 12 horas. Cuando sea aprobada, tendrás <b>24 horas</b> para recoger tus productos en tienda.
            </p>
            <div className="button-row" style={{ justifyContent: 'center', marginTop: 8 }}>
              <button className="btn" onClick={cart.dismissReserva}>Seguir comprando</button>
              <button
                className="btn primary"
                onClick={() => { cart.dismissReserva(); navigate('/reservas') }}
              >
                Ver mis reservas
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  ), document.body)
}
