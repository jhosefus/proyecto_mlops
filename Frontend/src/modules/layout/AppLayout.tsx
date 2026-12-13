import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/AuthContext'
import { ForcePasswordModal } from '../auth/ForcePasswordModal'
import { ProfileModal } from '../profile/ProfileModal'
import { NotificationBell } from '../notifications/NotificationBell'
import { CartDrawer } from '../cart/CartDrawer'
import { useCart } from '../cart/CartContext'
import { navigate } from '../navigation'
import { profileApi, resolveImageUrl } from '../../api/api'
import bolfLogo from '../../assets/bolf.png'

export function Brand({ variant = 'inline' }: { variant?: 'inline' | 'sidebar' }) {
  if (variant === 'sidebar') {
    return (
      <div className="brand brand--sidebar">
        <img src={bolfLogo} alt="Bolivia Fitness" className="brand__logo" />
        <span className="brand__name">
          Bolivia<small>Fitness</small>
        </span>
      </div>
    )
  }

  return (
    <div className="brand">
      <span className="material-icons" style={{ color: '#ff6255', fontSize: 22 }}>bolt</span>
      <span>
        Bolivia<small>Fitness</small>
      </span>
    </div>
  )
}

export function AppLayout({ children }: { children: ReactNode }) {
  const { user, logout, updateUser } = useAuth()
  const cart = useCart()
  const [showProfile, setShowProfile] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const currentPath = window.location.pathname

  // Mantener el chip del topbar sincronizado con el perfil real (nombre y foto).
  useEffect(() => {
    if (!user) return
    let active = true
    profileApi
      .get()
      .then((res) => {
        if (!active) return
        updateUser({
          nombre: res.data.nombre,
          apellido: res.data.apellido,
          email: res.data.email,
          foto_perfil: res.data.foto_perfil ?? null,
        })
      })
      .catch(() => {
        /* Si el token expiró, el guard de rutas se encarga del resto. */
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id_usuario])

  const exit = () => {
    logout()
    navigate('/login')
  }

  // 1. Si el rol es Cliente (4), mostrar Mi Fidelidad como su página principal.
  const isClient = user?.id_rol === 4

  const clientNavigation = [
    ['card_giftcard', 'Mi Fidelidad', '/fidelidad'],
    ['storefront', 'Catálogo', '/catalogo'],
    ['shopping_bag', 'Mis Compras', '/mis-compras'],
    ['bookmark', 'Mis Reservas', '/reservas'],
  ] as const

  // El panel del modelo ML (/dev/inittest) NO aparece aquí a propósito: es una herramienta
  // de desarrollo y sólo se alcanza escribiendo la URL. Así no se le ofrece al administrador
  // como si fuera una función del producto.
  const staffNavigation = [
    ['dashboard', 'Panel principal', '/dashboard'],
    ['inventory_2', 'Productos', '/productos'],
    ['people', 'Clientes', '/clientes'],
    ...(user?.id_rol === 1 ? [['badge', 'Empleados', '/empleados'] as const] : []),
  ] as const

  const navigation = isClient ? clientNavigation : staffNavigation

  const roleLabel =
    user?.id_rol === 1
      ? 'Administrador'
      : user?.id_rol === 2
        ? 'Cajas & Ventas'
        : user?.id_rol === 3
          ? 'Inventario'
          : 'Socio'

  const breadcrumbName = isClient
    ? currentPath === '/catalogo'
      ? 'Catálogo'
      : currentPath === '/fidelidad'
        ? 'Mi Fidelidad'
        : currentPath === '/reservas'
          ? 'Mis Reservas'
          : currentPath === '/mis-compras'
            ? 'Mis Compras'
            : 'Mi Fidelidad'
    : currentPath === '/clientes'
      ? 'Clientes'
      : currentPath === '/empleados'
        ? 'Empleados'
        : currentPath === '/dev/inittest'
          ? 'Modelo CART'
          : currentPath === '/productos' || currentPath === '/inventario'
            ? 'Productos'
            : 'Panel principal'

  return (
    <div className="app-shell">
      {menuOpen && <div className="sidebar-backdrop" onClick={() => setMenuOpen(false)} />}
      <aside className={`sidebar ${menuOpen ? 'is-open' : ''}`}>
        <button
          type="button"
          className="sidebar__close"
          onClick={() => setMenuOpen(false)}
          title="Cerrar menú"
          aria-label="Cerrar menú"
        >
          <span className="material-icons" style={{ fontSize: 20 }}>close</span>
        </button>
        <Brand variant="sidebar" />
        <nav className="nav">
          {navigation.map(([icon, label, to]) => {
            const isActive =
              currentPath === to ||
              (to === '/fidelidad' && currentPath === '/dashboard' && isClient) ||
              (to === '/productos' && currentPath === '/inventario')

            return (
              <a
                key={label}
                href={to}
                onClick={(event) => {
                  event.preventDefault()
                  setMenuOpen(false)
                  navigate(to)
                }}
                className={isActive ? 'active' : ''}
              >
                <span className="material-icons nav-icon">{icon}</span>
                {label}
              </a>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <button className="logout" onClick={exit}>
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 6 }}>logout</span>
            Cerrar sesión
          </button>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <button
            type="button"
            className="nav-toggle"
            onClick={() => setMenuOpen(true)}
            title="Menú"
            aria-label="Abrir menú"
          >
            <span className="material-icons">menu</span>
          </button>
          <div className="breadcrumb">
            {isClient ? 'Portal del Socio' : 'Panel de Control'}&nbsp; / &nbsp;
            <b>{breadcrumbName}</b>
          </div>
          <div className="top-search">
            <span className="material-icons" style={{ fontSize: 16, verticalAlign: 'middle', marginRight: 4 }}>search</span>
            Buscar...
          </div>
          {isClient && (
            <button
              type="button"
              className="notification cart-trigger"
              onClick={cart.open}
              title="Mi reserva"
              aria-label="Carrito de reserva"
            >
              <span className="material-icons" style={{ fontSize: 18, verticalAlign: 'middle' }}>shopping_cart</span>
              {cart.count > 0 && <span className="notif__badge">{cart.count > 9 ? '9+' : cart.count}</span>}
            </button>
          )}
          <NotificationBell />
          <div
            className="user-chip"
            role="button"
            tabIndex={0}
            title="Ver y editar mi perfil"
            style={{ cursor: 'pointer' }}
            onClick={() => setShowProfile(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') setShowProfile(true)
            }}
          >
            {user?.foto_perfil ? (
              <img
                src={resolveImageUrl(user.foto_perfil) ?? undefined}
                alt="Foto de perfil"
                className="avatar"
                style={{ objectFit: 'cover' }}
              />
            ) : (
              <span className="avatar">
                {user?.nombre
                  ? `${user.nombre[0]}${user.apellido ? user.apellido[0] : ''}`.toUpperCase()
                  : user?.email.slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="user-chip__info">
              {user?.nombre ? `${user.nombre} ${user.apellido || ''}` : user?.email.split('@')[0]}
              <small style={{ display: 'block', fontSize: 10, color: '#888', fontWeight: 500 }}>
                {roleLabel}
              </small>
            </span>
          </div>
        </header>

        {children}

        {/* Modal forzado si el usuario requiere cambio obligatorio de contraseña en primer login */}
        {user?.must_change_password && <ForcePasswordModal />}

        {/* Perfil propio (todos los roles): se abre al hacer clic en el chip del topbar */}
        {showProfile && <ProfileModal close={() => setShowProfile(false)} />}

        {/* Carrito de reserva (sólo clientes): se abre desde la barra superior */}
        {isClient && <CartDrawer />}
      </main>
    </div>
  )
}
