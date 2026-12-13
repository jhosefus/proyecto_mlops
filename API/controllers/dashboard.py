"""Controlador del Dashboard con métricas y alertas en tiempo real."""
import asyncio
from typing import Any, Dict, List

from ..config.db import fetch_all, fetch_row, fetch_val


async def get_dashboard(app) -> Dict[str, Any]:
    """
    Obtiene todas las métricas del dashboard en una sola llamada.
    Optimizado para reducir consultas a la BD.
    """
    # Ejecutar consultas en paralelo donde sea posible
    queries = {
        # 1. Productos más vendidos (últimos 30 días)
        "productos_mas_vendidos": """
            SELECT
                p.id_producto,
                p.nombre,
                SUM(d.cantidad) AS unidades,
                SUM(d.subtotal) AS ingresos
            FROM detalle_ventas d
            JOIN lotes l USING (id_lote)
            JOIN productos p USING (id_producto)
            JOIN ventas v ON v.id_venta = d.id_venta
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY p.id_producto, p.nombre
            ORDER BY unidades DESC
            LIMIT 10
        """,

        # 2. Empleados destacados (últimos 30 días)
        "empleados_destacados": """
            SELECT
                e.id_empleado,
                CONCAT(pe.nombre, ' ', pe.apellido) AS nombre,
                COUNT(v.id_venta) AS ventas,
                SUM(v.total) AS total
            FROM ventas v
            JOIN empleados e USING (id_empleado)
            JOIN personas pe ON pe.id_persona = e.id_persona
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY e.id_empleado, pe.nombre, pe.apellido
            ORDER BY total DESC
            LIMIT 10
        """,

        # 3. Clientes más fieles (últimos 30 días)
        "clientes_fieles": """
            SELECT
                c.id_cliente,
                CONCAT(p.nombre, ' ', p.apellido) AS nombre,
                COUNT(v.id_venta) AS compras,
                SUM(v.total) AS total,
                c.puntos_fidelidad
            FROM ventas v
            JOIN clientes c USING (id_cliente)
            JOIN personas p ON p.id_persona = c.id_persona
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY c.id_cliente, p.nombre, p.apellido, c.puntos_fidelidad
            ORDER BY total DESC
            LIMIT 10
        """,

        # 4. Rentabilidad por producto (para reabastecimiento)
        "rentabilidad_reabastecimiento": """
            SELECT
                p.id_producto,
                p.nombre,
                SUM(d.cantidad) AS unidades,
                ROUND(AVG(d.precio_unitario - l.precio_costo_unitario), 2) AS margen_unitario,
                ROUND(SUM(d.cantidad * (d.precio_unitario - l.precio_costo_unitario)), 2) AS margen_total
            FROM detalle_ventas d
            JOIN lotes l USING (id_lote)
            JOIN productos p USING (id_producto)
            JOIN ventas v ON v.id_venta = d.id_venta
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '90 days'
            GROUP BY p.id_producto, p.nombre
            ORDER BY margen_total DESC NULLS LAST
            LIMIT 10
        """,

        # 5. Alertas de inventario (bajo stock + próximos a vencer)
        "alertas_inventario": """
            SELECT
                p.id_producto,
                p.nombre,
                p.stock_total,
                MIN(l.fecha_vencimiento) AS vence_en,
                COALESCE(SUM(l.cantidad_actual) FILTER (WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE), 0) AS stock_vendible,
                c.nombre AS categoria
            FROM productos p
            LEFT JOIN lotes l USING (id_producto)
            LEFT JOIN categorias c USING (id_categoria)
            WHERE p.stock_total < 10
               OR EXISTS (
                   SELECT 1 FROM lotes l2
                   WHERE l2.id_producto = p.id_producto
                     AND l2.cantidad_actual > 0
                     AND l2.fecha_vencimiento <= CURRENT_DATE + 30
               )
            GROUP BY p.id_producto, p.nombre, p.stock_total, c.nombre
            HAVING p.stock_total < 10
               OR MIN(l.fecha_vencimiento) <= CURRENT_DATE + 30
            ORDER BY vence_en NULLS LAST
            LIMIT 20
        """,

        # 6. Ventas del mes actual
        "ventas_mes_actual": """
            SELECT
                COUNT(*) AS total_ventas,
                COALESCE(SUM(total), 0) AS total_ingresos,
                COUNT(DISTINCT id_cliente) AS clientes_unicos
            FROM ventas
            WHERE fecha_venta >= DATE_TRUNC('month', CURRENT_DATE)
        """,

        # 7. Valor de inventario actual
        "valor_inventario": """
            SELECT
                COALESCE(SUM(l.cantidad_actual * l.precio_costo_unitario), 0) AS valor_costo,
                COALESCE(SUM(l.cantidad_actual * p.precio_venta_base), 0) AS valor_venta
            FROM lotes l
            JOIN productos p USING (id_producto)
            WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE
        """,

        # 8. Productos por categoría
        "productos_por_categoria": """
            SELECT
                c.nombre AS categoria,
                COUNT(p.id_producto) AS total_productos,
                SUM(p.stock_total) AS stock_total
            FROM categorias c
            LEFT JOIN productos p ON p.id_categoria = c.id_categoria
            GROUP BY c.id_categoria, c.nombre
            ORDER BY total_productos DESC
        """,

        # 9. Reservas pendientes (modelo actual: cabecera `reservas`)
        "reservas_pendientes": """
            SELECT COUNT(*) AS count
            FROM reservas
            WHERE estado = 'pendiente'
        """,
    }

    # Las 9 consultas son independientes entre sí: se lanzan en paralelo con el pool
    # en lugar de secuencialmente (antes ~9 round-trips; ahora 1 lote concurrente).
    result = {}
    nombres = list(queries.keys())
    filas_por_consulta = await asyncio.gather(
        *(fetch_all(app, query) for query in queries.values())
    )
    for name, rows in zip(nombres, filas_por_consulta):
        result[name] = [dict(r) for r in rows]

    # Procesar resumen mensual
    ventas_mes = result.get("ventas_mes_actual", [{}])[0] if result.get("ventas_mes_actual") else {}
    valor_inv = result.get("valor_inventario", [{}])[0] if result.get("valor_inventario") else {}
    reservas_pend = result.get("reservas_pendientes", [{}])[0] if result.get("reservas_pendientes") else {}

    # Métricas principales para las tarjetas KPI
    result["kpis"] = {
        "total_ingresos_mes": float(ventas_mes.get("total_ingresos", 0)),
        "total_ventas_mes": int(ventas_mes.get("total_ventas", 0)),
        "clientes_unicos_mes": int(ventas_mes.get("clientes_unicos", 0)),
        "valor_inventario_costo": float(valor_inv.get("valor_costo", 0)),
        "valor_inventario_venta": float(valor_inv.get("valor_venta", 0)),
        "reservas_pendientes": int(reservas_pend.get("count", 0)),
        "alertas_criticas": len([a for a in result.get("alertas_inventario", []) if a.get("stock_vendible", 0) == 0]),
        "alertas_advertencia": len([a for a in result.get("alertas_inventario", []) if a.get("stock_vendible", 0) > 0 and a.get("stock_total", 0) < 10]),
    }

    # Sugerencias inteligentes basadas en datos
    result["sugerencias"] = _generar_sugerencias(result)

    return result


def _generar_sugerencias(data: Dict[str, List]) -> List[Dict[str, str]]:
    """Genera sugerencias accionables basadas en los datos del dashboard.

    Cada sugerencia es `{"tipo": ..., "texto": ...}` (sin emojis): el frontend
    elige el icono de Material y el color según `tipo`.
    """
    sugerencias: List[Dict[str, str]] = []

    # Stock crítico
    alertas = data.get("alertas_inventario", [])
    criticos = [a for a in alertas if a.get("stock_vendible", 0) == 0]
    if criticos:
        productos = ", ".join([a["nombre"] for a in criticos[:3]])
        sugerencias.append({
            "tipo": "critico",
            "texto": f"Sin stock vendible: {productos}. Reabastecer de inmediato.",
        })

    bajos = [a for a in alertas if 0 < a.get("stock_vendible", 0) < 10]
    if bajos:
        productos = ", ".join([a["nombre"] for a in bajos[:3]])
        sugerencias.append({
            "tipo": "bajo",
            "texto": f"Stock bajo: {productos}. Considerar un nuevo pedido.",
        })

    # Próximos a vencer
    por_vencer = [a for a in alertas if a.get("vence_en") and a.get("stock_vendible", 0) > 0]
    if por_vencer:
        por_vencer.sort(key=lambda x: x["vence_en"] or "9999-12-31")
        proximo = por_vencer[0]
        sugerencias.append({
            "tipo": "vencimiento",
            "texto": (
                f"Próximo a vencer: {proximo['nombre']} vence el {proximo['vence_en']}. "
                "Aplicar promoción FEFO."
            ),
        })

    # Rentabilidad
    rentabilidad = data.get("rentabilidad_reabastecimiento", [])
    if rentabilidad:
        top = rentabilidad[0]
        sugerencias.append({
            "tipo": "margen",
            "texto": (
                f"Mayor margen: {top['nombre']} (Bs. {top['margen_total']:,.2f} en 90 días). "
                "Priorizar stock."
            ),
        })

    # Clientes
    clientes = data.get("clientes_fieles", [])
    if clientes:
        top_cliente = clientes[0]
        sugerencias.append({
            "tipo": "cliente",
            "texto": (
                f"Cliente top: {top_cliente['nombre']} (Bs. {top_cliente['total']:,.2f}). "
                "Fidelizar con descuentos."
            ),
        })

    if not sugerencias:
        sugerencias = [
            {"tipo": "ok", "texto": "Todo bajo control. Inventario saludable y ventas estables."},
            {"tipo": "tendencia", "texto": "Revisar tendencias semanales para planificar compras."},
        ]

    return sugerencias


async def get_dashboard_charts(app) -> Dict[str, Any]:
    """Datos para los gráficos del dashboard (una sola tanda concurrente)."""
    queries = {
        # Ventas últimos 7 días
        "ventas_7d": """
            SELECT DATE(fecha_venta) AS fecha, COUNT(*) AS ventas,
                   COALESCE(SUM(total), 0) AS ingresos
            FROM ventas
            WHERE fecha_venta >= CURRENT_DATE - INTERVAL '7 days'
            GROUP BY DATE(fecha_venta)
            ORDER BY fecha
        """,
        # Tendencia de los últimos 30 días
        "ventas_30d": """
            SELECT DATE(fecha_venta) AS fecha, COUNT(*) AS ventas,
                   COALESCE(SUM(total), 0) AS ingresos
            FROM ventas
            WHERE fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY DATE(fecha_venta)
            ORDER BY fecha
        """,
        # Top 5 productos por ingresos (últimos 30 días)
        "top_productos": """
            SELECT p.nombre, SUM(d.cantidad) AS unidades, SUM(d.subtotal) AS ingresos
            FROM detalle_ventas d
            JOIN lotes l USING (id_lote)
            JOIN productos p USING (id_producto)
            JOIN ventas v ON v.id_venta = d.id_venta
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY p.id_producto, p.nombre
            ORDER BY ingresos DESC
            LIMIT 5
        """,
        # Distribución de ventas por método de pago
        "metodos_pago": """
            SELECT metodo_pago, COUNT(*) AS cantidad, COALESCE(SUM(total), 0) AS total
            FROM ventas
            WHERE fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY metodo_pago
            ORDER BY total DESC
        """,
        # Stock por categoría (vendible)
        "stock_por_categoria": """
            SELECT c.nombre AS categoria,
                   COALESCE(SUM(l.cantidad_actual) FILTER (
                       WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE
                   ), 0) AS stock_vendible
            FROM categorias c
            LEFT JOIN productos p ON p.id_categoria = c.id_categoria
            LEFT JOIN lotes l ON l.id_producto = p.id_producto
            GROUP BY c.id_categoria, c.nombre
            ORDER BY stock_vendible DESC
        """,
        # Ingresos por categoría (últimos 30 días)
        "ingresos_por_categoria": """
            SELECT COALESCE(c.nombre, 'Sin categoría') AS categoria,
                   COALESCE(SUM(d.subtotal), 0) AS ingresos,
                   COALESCE(SUM(d.cantidad), 0) AS unidades
            FROM detalle_ventas d
            JOIN lotes l USING (id_lote)
            JOIN productos p USING (id_producto)
            LEFT JOIN categorias c USING (id_categoria)
            JOIN ventas v ON v.id_venta = d.id_venta
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY COALESCE(c.nombre, 'Sin categoría')
            ORDER BY ingresos DESC
            LIMIT 6
        """,
        # Reservas por estado (modelo actual)
        "reservas_por_estado": """
            SELECT estado, COUNT(*) AS cantidad
            FROM reservas
            GROUP BY estado
            ORDER BY cantidad DESC
        """,
        # Empleados destacados (últimos 30 días)
        "top_empleados": """
            SELECT CONCAT(pe.nombre, ' ', pe.apellido) AS nombre,
                   COUNT(v.id_venta) AS ventas, COALESCE(SUM(v.total), 0) AS total
            FROM ventas v
            JOIN empleados e USING (id_empleado)
            JOIN personas pe ON pe.id_persona = e.id_persona
            WHERE v.fecha_venta >= CURRENT_DATE - INTERVAL '30 days'
            GROUP BY pe.nombre, pe.apellido
            ORDER BY total DESC
            LIMIT 5
        """,
    }

    nombres = list(queries.keys())
    filas = await asyncio.gather(*(fetch_all(app, q) for q in queries.values()))
    return {name: [dict(r) for r in rows] for name, rows in zip(nombres, filas)}