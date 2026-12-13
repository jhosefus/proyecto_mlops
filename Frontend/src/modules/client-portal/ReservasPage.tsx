import { AppLayout } from '../layout/AppLayout'
import { ReservaClienteList } from '../reservas/ReservaClienteList'

/**
 * Página de reservas del cliente (rol 4).
 *
 * Una reserva es un carrito con un único código: se solicita desde el catálogo
 * o las recomendaciones, la aprueba un empleado y luego hay 24 horas para retirar.
 */
export function ReservasPage() {
  return (
    <AppLayout>
      <div className="page">
        <section className="hero client-hero">
          <span className="eyebrow">
            <span className="material-icons" style={{ fontSize: 15, verticalAlign: 'middle' }}>bookmark</span>
            &nbsp;PORTAL DEL CLIENTE
          </span>
          <h1>Mis Reservas</h1>
          <p>
            Arma tu reserva desde el catálogo y sigue su estado. Un empleado debe aprobarla;
            la solicitud pendiente vence en 12 horas y, una vez aprobada, tendrás <b>24 horas</b> para retirar tus productos en tienda.
          </p>
        </section>

        <ReservaClienteList />
      </div>
    </AppLayout>
  )
}
