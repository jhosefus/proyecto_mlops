"""Módulo de notificaciones y alertas de bajo stock."""
from __future__ import annotations

from typing import Any, Dict, List

from ..config.cache import invalidate_pattern
from ..config.db import fetch_all, fetch_row, fetch_val, run_in_transaction
from ..config.settings import settings


# Umbrales de alerta configurables
LOW_STOCK_THRESHOLD = 10  # unidades
EXPIRY_WARNING_DAYS = 30  # días antes del vencimiento


async def check_low_stock_alerts(app) -> List[Dict[str, Any]]:
    """
    Verifica productos con bajo stock o lotes próximos a vencer.
    Retorna lista de alertas para el dashboard/notificaciones.
    """
    # Productos con stock total bajo (usando stock_total desnormalizado como referencia
    # rápida). El filtro por vencimiento va SOLO en el HAVING: `MIN(...)` es un agregado
    # y PostgreSQL no permite usarlo en WHERE (error 42803).
    rows = await fetch_all(
        app,
        """
        SELECT
            p.id_producto,
            p.nombre,
            p.stock_total,
            c.nombre AS categoria,
            MIN(l.fecha_vencimiento) AS vence_en
        FROM productos p
        LEFT JOIN categorias c ON c.id_categoria = p.id_categoria
        LEFT JOIN lotes l ON l.id_producto = p.id_producto
            AND l.cantidad_actual > 0
            AND l.fecha_vencimiento >= CURRENT_DATE
        GROUP BY p.id_producto, p.nombre, p.stock_total, c.nombre
        HAVING p.stock_total < $1
           OR MIN(l.fecha_vencimiento) <= CURRENT_DATE + ($2::int)
        ORDER BY p.stock_total ASC, vence_en ASC NULLS LAST
        LIMIT 50
        """,
        LOW_STOCK_THRESHOLD,
        EXPIRY_WARNING_DAYS,
    )

    alerts = []
    for row in rows:
        stock = row["stock_total"] or 0
        vence_en = row["vence_en"]
        alert_type = []
        if stock < LOW_STOCK_THRESHOLD:
            alert_type.append("bajo_stock")
        if vence_en:
            from datetime import date, timedelta
            days_left = (vence_en - date.today()).days
            if days_left <= EXPIRY_WARNING_DAYS:
                alert_type.append("proximo_vencimiento")

        alerts.append({
            "id_producto": row["id_producto"],
            "producto": row["nombre"],
            "categoria": row["categoria"],
            "stock_actual": stock,
            "vence_en": vence_en.isoformat() if vence_en else None,
            "dias_para_vencer": (vence_en - date.today()).days if vence_en else None,
            "tipo_alerta": alert_type,
            "severidad": "critica" if stock == 0 or (vence_en and (vence_en - date.today()).days <= 7) else "advertencia",
        })

    return alerts


async def check_product_stock(app, product_id: int) -> Dict[str, Any]:
    """
    Verifica el stock real vendible de un producto (considerando lotes no vencidos).
    """
    # Obtener stock por lotes no vencidos
    rows = await fetch_all(
        app,
        """
        SELECT
            l.id_lote,
            l.cantidad_actual,
            l.fecha_vencimiento,
            l.precio_costo_unitario
        FROM lotes l
        WHERE l.id_producto = $1
          AND l.cantidad_actual > 0
          AND l.fecha_vencimiento >= CURRENT_DATE
        ORDER BY l.fecha_vencimiento ASC
        """,
        product_id,
    )

    total_vendible = sum(r["cantidad_actual"] for r in rows)
    proximo_vencer = None
    if rows:
        proximo_vencer = min(r["fecha_vencimiento"] for r in rows)

    return {
        "id_producto": product_id,
        "stock_vendible_total": total_vendible,
        "lotes_activos": len(rows),
        "proximo_vencimiento": proximo_vencer.isoformat() if proximo_vencer else None,
        "detalle_lotes": [
            {
                "id_lote": r["id_lote"],
                "cantidad": r["cantidad_actual"],
                "vence": r["fecha_vencimiento"].isoformat(),
            }
            for r in rows
        ],
    }


async def get_notifications_for_user(app, user_id: int, role_id: int) -> List[Dict[str, Any]]:
    """
    Obtiene notificaciones relevantes para el usuario según su rol.
    """
    notifications = []

    if role_id in (1, 3):  # Admin e Inventario
        # Alertas de bajo stock
        stock_alerts = await check_low_stock_alerts(app)
        for alert in stock_alerts:
            if alert["severidad"] == "critica":
                notifications.append({
                    "tipo": "stock",
                    "titulo": f"Stock crítico: {alert['producto']}",
                    "mensaje": f"Quedan {alert['stock_actual']} unidades. {alert['categoria'] or 'Sin categoría'}",
                    "severidad": "critica",
                    "accion": f"/productos/{alert['id_producto']}",
                    "datos": alert,
                })
            elif alert["tipo_alerta"] and "proximo_vencimiento" in alert["tipo_alerta"]:
                notifications.append({
                    "tipo": "vencimiento",
                    "titulo": f"Próximo a vencer: {alert['producto']}",
                    "mensaje": f"Vence en {alert['dias_para_vencer']} días ({alert['vence_en']})",
                    "severidad": "advertencia",
                    "accion": f"/productos/{alert['id_producto']}",
                    "datos": alert,
                })

    if role_id in (1, 2):  # Admin y Cajas
        # Cada reserva pendiente aparece como un aviso con su detalle, para que el
        # empleado vea de un vistazo el inicio de reserva: cliente, productos y cantidad.
        from . import reservas as reservas_controller
        pending = await reservas_controller.list_reservations(app, pending_only=True)
        for reserva in pending:
            cliente = reserva.get("cliente") or "Cliente"
            codigo = reserva.get("codigo_reserva")
            detalle = reservas_controller.formatear_items(reserva.get("items"))
            total = reserva.get("total_unidades", 0)
            notifications.append({
                "tipo": "reserva_nueva",
                "titulo": f"Inicio de reserva · {cliente}",
                "mensaje": f"{detalle} — {total} unidad(es) · Código {codigo}",
                "severidad": "info",
                "accion": "/reservas",
                "datos": {
                    "codigo_reserva": codigo,
                    "cliente": cliente,
                    "productos": reserva.get("items"),
                    "total_unidades": total,
                },
            })

    if role_id == 4:  # Cliente: estado de sus reservas
        notifications.extend(await _client_reservation_notifications(app, user_id))

    return notifications


async def _client_reservation_notifications(app, user_id: int) -> List[Dict[str, Any]]:
    """Avisos vigentes de reservas del cliente (sin persistencia: se calculan)."""
    from . import reservas as reservas_controller

    client_id = await fetch_val(
        app,
        """SELECT c.id_cliente FROM clientes c
           JOIN usuarios u USING (id_persona) WHERE u.id_usuario = $1""",
        user_id,
    )
    if client_id is None:
        return []

    result: List[Dict[str, Any]] = []
    for reserva in await reservas_controller.list_client_reservations(app, int(client_id)):
        estado = reserva["estado"]
        codigo = reserva.get("codigo_reserva")
        if estado == "pendiente":
            result.append({
                "tipo": "reserva_pendiente",
                "titulo": "Reserva esperando aprobación",
                "mensaje": f"Tu reserva {codigo} está pendiente de aprobación por un empleado.",
                "severidad": "advertencia",
                "accion": "/reservas",
                "datos": {"codigo_reserva": codigo},
            })
        elif estado == "aprobada":
            vence = reserva.get("fecha_expiracion")
            result.append({
                "tipo": "reserva_aprobada",
                "titulo": "Reserva aprobada",
                "mensaje": f"Retira tu reserva {codigo} antes de {vence}.",
                "severidad": "info",
                "accion": "/reservas",
                "datos": {"codigo_reserva": codigo, "fecha_expiracion": vence},
            })
    return result