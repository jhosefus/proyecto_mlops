import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./modules/auth/AuthContext";
import { CartProvider } from "./modules/cart/CartContext";
import { LoginPage } from "./modules/auth/LoginPage";
import { MfaPage } from "./modules/auth/MfaPage";
import { DashboardPage } from "./modules/dashboard/DashboardPage";
import { UsersPage } from "./modules/users/UsersPage";
import { ClientsPage } from "./modules/clients/ClientsPage";
import { ProductsPage } from "./modules/products/ProductsPage";
import { ClientDashboard } from "./modules/client-portal/ClientDashboard";
import { FidelidadPage } from "./modules/client-portal/FidelidadPage";
import { DevModelPage } from "./modules/dev/DevModelPage";
import { ReservasPage } from "./modules/client-portal/ReservasPage";
import { ReservasEmpleadoPage } from "./modules/reservas/ReservasEmpleadoPage";
import { EmployeesPage } from "./modules/employees/EmployeesPage";
import { VentasAdminPage } from "./modules/ventas/VentasAdminPage";
import { VentasEmpleadoPage } from "./modules/ventas/VentasEmpleadoPage";
import { navigate } from "./modules/navigation";

export default function App() {
  const [path, setPath] = useState(window.location.pathname);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    window.addEventListener("app:navigate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("app:navigate", onPop);
    };
  }, []);

  return (
    <AuthProvider>
      <CartProvider>
        <RouteView path={path} />
      </CartProvider>
    </AuthProvider>
  );
}

function RouteView({ path }: { path: string }) {
  const { user } = useAuth();

  // No autenticado
  if (!user && path !== "/login" && path !== "/verificacion") {
    navigate("/login");
    return null;
  }

  // Rutas de autenticacion
  if (path === "/login") return <LoginPage />;
  if (path === "/verificacion") return <MfaPage />;

  // Ruta de desarrollo, integrada al layout de negocio para mantener navegación y estilos.
  // import.meta.env.DEV es false en `npm run build`: Vite elimina el bloque del bundle,
  // así que /dev/inittest no existe en producción. El backend también responde 404
  // salvo que APP_ENV=development.
  if (import.meta.env.DEV && path === "/dev/inittest" && user?.id_rol === 1) {
    return <DevModelPage />;
  }

  // 1. Control de acceso para ROL CLIENTE (id_rol === 4)
  if (user?.id_rol === 4) {
    if (path === "/catalogo") {
      return <ClientDashboard initialTab="catalogo" />;
    }
    // Página propia (no una pestaña): fidelidad + recomendaciones del cliente.
    if (path === "/fidelidad" || path === "/dashboard") {
      return <FidelidadPage />;
    }
    // Enlace antiguo: las recomendaciones ahora viven dentro de Fidelidad.
    if (path === "/recomendaciones") {
      navigate("/fidelidad");
      return null;
    }
    if (path === "/reservas") {
      return <ReservasPage />;
    }
    if (path === "/mis-compras") {
      return <ClientDashboard initialTab="compras" />;
    }
    // La página principal del cliente es Mi Fidelidad.
    navigate("/fidelidad");
    return null;
  }

  // 2. Control de acceso para ROLES INTERNOS (Admin, Cajas, Inventario)
  if (path === "/usuarios") {
    if (user?.id_rol !== 1) {
      navigate("/dashboard");
      return null;
    }
    return <UsersPage />;
  }

  if (path === "/empleados") {
    // Solo Administrador (1)
    if (user?.id_rol !== 1) {
      navigate("/dashboard");
      return null;
    }
    return <EmployeesPage />;
  }

  if (path === "/clientes") {
    // Permitido para Administrador (1) y Cajas (2)
    if (user?.id_rol !== 1 && user?.id_rol !== 2) {
      navigate("/dashboard");
      return null;
    }
    return <ClientsPage />;
  }

  if (path === "/productos" || path === "/inventario") {
    // Permitido para Administrador (1), Cajas (2) e Inventario (3)
    if (user?.id_rol !== 1 && user?.id_rol !== 2 && user?.id_rol !== 3) {
      navigate("/dashboard");
      return null;
    }
    return <ProductsPage />;
  }

  if (path === "/reservas") {
    // Permitido para Administrador (1) y Cajas (2) - gestión de reservas
    if (user?.id_rol !== 1 && user?.id_rol !== 2) {
      navigate("/dashboard");
      return null;
    }
    return <ReservasEmpleadoPage />;
  }

  if (path === "/ventas") {
    // Admin ve el consolidado; cajas accede a su historial de ventas.
    if (user?.id_rol !== 1 && user?.id_rol !== 2) {
      navigate("/dashboard");
      return null;
    }
    return user.id_rol === 1 ? <VentasAdminPage /> : <VentasEmpleadoPage />;
  }

  if (path === "/mis-ventas") {
    // Permitido para Administrador (1) y Cajas (2) - mis ventas
    if (user?.id_rol !== 1 && user?.id_rol !== 2) {
      navigate("/dashboard");
      return null;
    }
    return <VentasEmpleadoPage />;
  }

  if (path === "/mis-compras" || path === "/catalogo" || path === "/recomendaciones" || path === "/fidelidad") {
    navigate("/dashboard");
    return null;
  }

  return <DashboardPage />;
}
