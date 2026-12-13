"""Persistencia y reglas del ciclo de vida de reservas de productos.

Modelo actual: una reserva es un **carrito** (tabla `reservas`) con un único
código y varios productos (`reserva_items`). La solicitud espera aprobación por
12 horas; una vez aprobada por un empleado, el cliente tiene 24 horas para retirarla.
"""
from __future__ import annotations

import json
from datetime import timedelta
from secrets import token_hex
from typing import Iterable

from fastapi import HTTPException

from ..config import events
from ..config.cache import invalidate_pattern
from ..config.db import fetch_all, fetch_val, run_in_transaction
from ..config.email import send_purchase_confirmation_email

# Estados que ocupan stock y cuentan como reserva "activa".
ACTIVE_STATES = ("pendiente", "aprobada")
# Ventana para que un empleado apruebe la solicitud. Se envían como `timedelta`
# porque asyncpg codifica el parámetro `interval` de PostgreSQL a partir de un
# objeto `datetime.timedelta` (una cadena como "2 days" provoca un DataError).
PENDING_WINDOW = timedelta(hours=12)
# Ventana para retirar una reserva ya aprobada.
PICKUP_WINDOW = timedelta(hours=24)
# Una sola reserva activa por cliente: no puede crear otra hasta retirarla
# (marcada como «retirada») o hasta que venza.
MAX_ACTIVE_PER_CLIENT = 1
# Máximo de unidades (suma de cantidades) que puede tener una misma reserva.
MAX_UNITS_PER_RESERVATION = 10

_GROUP_SELECT = """
SELECT r.id_reserva, r.id_cliente, r.id_empleado, r.codigo_reserva, r.estado,
       r.fecha_solicitud, r.fecha_aprobacion, r.fecha_expiracion,
       CONCAT(pe.nombre, ' ', pe.apellido) AS cliente,
       COALESCE(SUM(ri.cantidad), 0) AS total_unidades,
       COALESCE(json_agg(json_build_object(
           'id_producto', ri.id_producto,
           'producto_nombre', p.nombre,
           'cantidad', ri.cantidad,
           'precio_unitario', p.precio_venta_base,
           'url_imagen', p.url_imagen
       ) ORDER BY ri.id_item) FILTER (WHERE ri.id_item IS NOT NULL), '[]'::json) AS items
FROM reservas r
JOIN clientes c USING (id_cliente)
JOIN personas pe USING (id_persona)
LEFT JOIN reserva_items ri ON ri.id_reserva = r.id_reserva
LEFT JOIN productos p ON p.id_producto = ri.id_producto
"""


def _normalize_items(items: Iterable[dict]) -> list[dict]:
    """Une líneas repetidas del mismo producto y descarta cantidades no válidas."""
    merged: dict[int, int] = {}
    for item in items:
        product_id = int(item.get("product_id") or 0)
        cantidad = int(item.get("cantidad") or 0)
        if product_id <= 0:
            raise HTTPException(422, "Producto inválido en el carrito.")
        if cantidad <= 0:
            raise HTTPException(422, "Las cantidades deben ser mayores que cero.")
        merged[product_id] = merged.get(product_id, 0) + cantidad
    if not merged:
        raise HTTPException(422, "El carrito está vacío.")
    total_unidades = sum(merged.values())
    if total_unidades > MAX_UNITS_PER_RESERVATION:
        raise HTTPException(
            422,
            f"Solo puedes reservar hasta {MAX_UNITS_PER_RESERVATION} productos por reserva.",
        )
    return [{"product_id": pid, "cantidad": qty} for pid, qty in merged.items()]


def formatear_items(items, max_items: int = 3) -> str:
    """Resumen legible de un carrito: «2× Whey, 1× Creatina y 2 más»."""
    partes = [
        f"{int(item.get('cantidad') or 0)}× "
        f"{item.get('producto_nombre') or item.get('nombre') or 'Producto'}"
        for item in (items or [])
    ]
    if not partes:
        return "Sin productos"
    texto = ", ".join(partes[:max_items])
    if len(partes) > max_items:
        texto += f" y {len(partes) - max_items} más"
    return texto


def _row_to_group(row) -> dict:
    group = dict(row)
    items = group.get("items")
    if isinstance(items, str):
        items = json.loads(items)
    group["items"] = [
        {**item, "cantidad": int(item["cantidad"]), "precio_unitario": float(item["precio_unitario"] or 0)}
        for item in (items or [])
    ]
    group["total_unidades"] = int(group.get("total_unidades") or sum(i["cantidad"] for i in group["items"]))
    return group


async def _fetch_group(app, reserva_id: int) -> dict:
    rows = await fetch_all(
        app,
        f"{_GROUP_SELECT} WHERE r.id_reserva = $1 GROUP BY r.id_reserva, pe.nombre, pe.apellido",
        reserva_id,
    )
    if not rows:
        raise HTTPException(404, "Reserva no encontrada.")
    return _row_to_group(rows[0])


async def create_cart_reservation(app, client_id: int, items: Iterable[dict]) -> dict:
    """Crea una reserva (un código) con todos los productos del carrito."""
    # Antes de contar reservas activas, vence las que ya pasaron de plazo.
    await cancel_expired_reservations(app)
    normalized = _normalize_items(items)

    async def operation(conn):
        activas = await conn.fetchval(
            """SELECT COUNT(*) FROM reservas
               WHERE id_cliente = $1 AND estado = ANY($2::varchar[])
                 AND (fecha_expiracion IS NULL OR fecha_expiracion > CURRENT_TIMESTAMP)""",
            client_id,
            list(ACTIVE_STATES),
        )
        if int(activas or 0) >= MAX_ACTIVE_PER_CLIENT:
            raise HTTPException(
                409,
                "Ya tienes una reserva en curso. Debes retirarla (o esperar a que "
                "venza) antes de crear una nueva.",
            )

        nombres: dict[int, str] = {}
        for item in normalized:
            product = await conn.fetchrow(
                "SELECT id_producto, nombre FROM productos WHERE id_producto = $1",
                item["product_id"],
            )
            if not product:
                raise HTTPException(404, f"Producto {item['product_id']} no encontrado.")
            nombres[item["product_id"]] = product["nombre"]

        # Bloqueo por producto: serializa solicitudes simultáneas y descuenta lo ya
        # comprometido en reservas pendientes o aprobadas.
        for item in normalized:
            await conn.execute("SELECT pg_advisory_xact_lock($1)", item["product_id"])
            stock = await conn.fetchval(
                """SELECT COALESCE(SUM(l.cantidad_actual), 0) FROM lotes l
                   WHERE l.id_producto = $1 AND l.cantidad_actual > 0
                     AND l.fecha_vencimiento >= CURRENT_DATE""",
                item["product_id"],
            )
            reserved = await conn.fetchval(
                """SELECT COALESCE(SUM(ri.cantidad), 0)
                   FROM reserva_items ri JOIN reservas r USING (id_reserva)
                   WHERE ri.id_producto = $1 AND r.estado = ANY($2::varchar[])
                     AND (r.fecha_expiracion IS NULL OR r.fecha_expiracion > CURRENT_TIMESTAMP)""",
                item["product_id"],
                list(ACTIVE_STATES),
            )
            available = int(stock or 0) - int(reserved or 0)
            if item["cantidad"] > available:
                raise HTTPException(
                    409,
                    f"No hay suficientes unidades de «{nombres[item['product_id']]}» para completar tu solicitud. "
                    f"Quedan {max(available, 0)} disponibles; puedes ajustar la cantidad y volver a reservar. "
                    "Tu solicitud no se registró y no se descontó stock.",
                )

        code = f"RSV-{token_hex(3).upper()}"
        header = await conn.fetchrow(
            """INSERT INTO reservas
                   (id_cliente, codigo_reserva, estado, fecha_solicitud, fecha_expiracion)
               VALUES ($1, $2, 'pendiente', CURRENT_TIMESTAMP,
                       CURRENT_TIMESTAMP + $3::interval)
               RETURNING id_reserva""",
            client_id,
            code,
            PENDING_WINDOW,
        )
        for item in normalized:
            await conn.execute(
                "INSERT INTO reserva_items (id_reserva, id_producto, cantidad) VALUES ($1, $2, $3)",
                header["id_reserva"],
                item["product_id"],
                item["cantidad"],
            )
        return int(header["id_reserva"])

    reserva_id = await run_in_transaction(app, operation)
    # El stock disponible cambió: la caché de recomendaciones queda obsoleta.
    await invalidate_pattern(app, "ml:recommendations:*")

    group = await _fetch_group(app, reserva_id)

    cliente = await fetch_val(
        app,
        """SELECT CONCAT(p.nombre, ' ', p.apellido) FROM clientes c
           JOIN personas p USING (id_persona) WHERE c.id_cliente = $1""",
        client_id,
    )
    await events.send_to_roles(app, (1, 2), {
        "tipo": "reserva_nueva",
        "titulo": f"Inicio de reserva · {cliente or 'un cliente'}",
        "mensaje": (
            f"{formatear_items(group['items'])} — {group['total_unidades']} unidad(es) "
            f"· Código {group['codigo_reserva']}"
        ),
        "severidad": "info",
        "accion": "/reservas",
        "datos": {
            "codigo_reserva": group["codigo_reserva"],
            "id_reserva": reserva_id,
            "cliente": cliente,
            "productos": group["items"],
            "total_unidades": group["total_unidades"],
        },
    })
    return group


async def create_reservation(app, client_id: int, product_id: int, quantity: int) -> dict:
    """Atajo de una sola línea (usado por el botón «Reservar» del catálogo)."""
    return await create_cart_reservation(app, client_id, [{"product_id": product_id, "cantidad": quantity}])


async def list_client_reservations(app, client_id: int) -> list[dict]:
    rows = await fetch_all(
        app,
        f"""{_GROUP_SELECT}
            WHERE r.id_cliente = $1
            GROUP BY r.id_reserva, pe.nombre, pe.apellido
            ORDER BY r.fecha_solicitud DESC""",
        client_id,
    )
    return [_row_to_group(row) for row in rows]


async def list_reservations(app, *, pending_only: bool = False) -> list[dict]:
    where = "WHERE r.estado = 'pendiente'" if pending_only else ""
    rows = await fetch_all(
        app,
        f"""{_GROUP_SELECT}
            {where}
            GROUP BY r.id_reserva, pe.nombre, pe.apellido
            ORDER BY r.fecha_solicitud DESC LIMIT 200""",
    )
    return [_row_to_group(row) for row in rows]


async def approve_reservation(app, code: str, employee_id: int | None) -> dict:
    """Aprueba una solicitud pendiente y abre la ventana de retirada (24 horas)."""
    code = code.strip().upper()

    async def operation(conn):
        row = await conn.fetchrow(
            """UPDATE reservas
               SET estado = 'aprobada', id_empleado = $2,
                   fecha_aprobacion = CURRENT_TIMESTAMP,
                   fecha_expiracion = CURRENT_TIMESTAMP + $3::interval
               WHERE codigo_reserva = $1 AND estado = 'pendiente'
               RETURNING id_reserva, id_cliente, codigo_reserva, estado, fecha_expiracion""",
            code,
            employee_id,
            PICKUP_WINDOW,
        )
        if row:
            return dict(row)
        existe = await conn.fetchval("SELECT 1 FROM reservas WHERE codigo_reserva = $1", code)
        if existe:
            raise HTTPException(409, "La reserva ya fue aprobada o procesada.")
        raise HTTPException(404, "No se encontró una solicitud con ese código.")

    result = await run_in_transaction(app, operation)
    await invalidate_pattern(app, "ml:recommendations:*")

    await events.send_to_client(app, result["id_cliente"], {
        "tipo": "reserva",
        "titulo": "Reserva aprobada",
        "mensaje": f"Tu reserva {result['codigo_reserva']} fue aprobada. Tienes 24 horas para retirarla.",
        "severidad": "info",
        "accion": "/reservas",
        "datos": {"codigo_reserva": result["codigo_reserva"]},
    })
    return result


def _resolver_items_retiro(reservado: list[dict], pedidos: Iterable[dict] | None) -> list[dict]:
    """Valida las cantidades entregadas al retirar contra lo reservado.

    Si `pedidos` es None se factura todo lo reservado. Si se envía, cada producto
    debe pertenecer a la reserva y no puede superar lo reservado (se admite
    entregar menos; las líneas con cantidad 0 se descartan).
    """
    if pedidos is None:
        return [
            {
                "id_producto": r["id_producto"],
                "producto_nombre": r["producto_nombre"],
                "cantidad": r["cantidad"],
            }
            for r in reservado
        ]

    por_producto = {r["id_producto"]: r for r in reservado}
    entregados: dict[int, int] = {}
    for item in pedidos:
        pid = int(item.get("product_id") or 0)
        cantidad = int(item.get("cantidad") or 0)
        if pid not in por_producto:
            raise HTTPException(422, "Un producto entregado no pertenece a la reserva.")
        if cantidad < 0:
            raise HTTPException(422, "Las cantidades no pueden ser negativas.")
        if cantidad > por_producto[pid]["cantidad"]:
            raise HTTPException(
                422,
                f"No puedes entregar más de {por_producto[pid]['cantidad']} unidad(es) de "
                f"«{por_producto[pid]['producto_nombre']}».",
            )
        entregados[pid] = entregados.get(pid, 0) + cantidad

    items = [
        {
            "id_producto": pid,
            "producto_nombre": por_producto[pid]["producto_nombre"],
            "cantidad": qty,
        }
        for pid, qty in entregados.items()
        if qty > 0
    ]
    if not items:
        raise HTTPException(422, "Debes entregar al menos un producto para registrar la venta.")
    return items


async def complete_reservation(
    app,
    code: str,
    employee_id: int | None,
    *,
    metodo_pago: str = "efectivo",
    monto_recibido=None,
    cambio=None,
    items: Iterable[dict] | None = None,
) -> dict:
    """Marca como 'retirada' una reserva aprobada y la registra como venta.

    La retirada es la compra efectiva: se factura la reserva (descuenta stock,
    genera el comprobante y acredita los puntos) en la misma transacción, de modo
    que si falta stock la reserva no llega a marcarse como retirada. El empleado
    registra la forma de venta, el monto recibido y el cambio entregado; `items`
    permite entregar menos unidades de las reservadas.
    """
    from . import sales as sales_controller

    code = code.strip().upper()

    async def operation(conn):
        row = await conn.fetchrow(
            """UPDATE reservas
               SET estado = 'retirada', id_empleado = COALESCE($2, id_empleado)
               WHERE codigo_reserva = $1 AND estado = 'aprobada'
                 AND (fecha_expiracion IS NULL OR fecha_expiracion > CURRENT_TIMESTAMP)
               RETURNING id_reserva, id_cliente, codigo_reserva, estado""",
            code,
            employee_id,
        )
        if not row:
            estado = await conn.fetchval("SELECT estado FROM reservas WHERE codigo_reserva = $1", code)
            if not estado:
                raise HTTPException(404, "No se encontró una reserva con ese código.")
            if estado == "pendiente":
                raise HTTPException(409, "La reserva aún no fue aprobada.")
            raise HTTPException(409, f"La reserva no puede retirarse (estado actual: {estado}).")

        lineas = await conn.fetch(
            """SELECT ri.id_producto,
                      COALESCE(p.nombre, 'Producto') AS producto_nombre,
                      ri.cantidad
               FROM reserva_items ri
               LEFT JOIN productos p ON p.id_producto = ri.id_producto
               WHERE ri.id_reserva = $1
               ORDER BY ri.id_item""",
            row["id_reserva"],
        )
        reservado = [
            {
                "id_producto": int(linea["id_producto"]),
                "producto_nombre": linea["producto_nombre"],
                "cantidad": int(linea["cantidad"]),
            }
            for linea in lineas
        ]
        items_venta = _resolver_items_retiro(reservado, items)

        # La retirada queda registrada como una venta normal de la caja.
        venta = await sales_controller.registrar_venta_reserva(
            conn,
            id_cliente=row["id_cliente"],
            id_empleado=employee_id,
            items=items_venta,
            metodo_pago=metodo_pago,
            monto_recibido=monto_recibido,
            cambio=cambio,
        )
        return {**dict(row), "venta": venta}

    result = await run_in_transaction(app, operation)
    await invalidate_pattern(app, "ml:recommendations:*")

    venta = result["venta"]
    total_unidades = sum(int(item["cantidad"]) for item in venta["items"])
    detalle = formatear_items(venta["items"], max_items=5)
    await events.send_to_client(app, result["id_cliente"], {
        "tipo": "reserva",
        "titulo": "¡Retiraste tu reserva!",
        "mensaje": (
            f"Compra {venta['codigo_unico']}: {detalle} — {total_unidades} unidad(es), "
            f"Bs. {venta['total']:.2f} ({venta['metodo_pago']}). Ganaste "
            f"{venta['puntos_ganados']} punto(s); ahora tienes {venta['puntos_fidelidad']} pts."
        ),
        "severidad": "info",
        "accion": "/mis-compras",
        "datos": {
            "codigo_reserva": result["codigo_reserva"],
            "codigo_unico": venta["codigo_unico"],
            "id_venta": venta["id_venta"],
            "items": venta["items"],
            "total_unidades": total_unidades,
            "total": venta["total"],
            "metodo_pago": venta["metodo_pago"],
            "monto_recibido": venta["monto_recibido"],
            "cambio": venta["cambio"],
            "puntos_ganados": venta["puntos_ganados"],
            "puntos_fidelidad": venta["puntos_fidelidad"],
        },
    })

    # Correo de confirmación (mismo comportamiento que una venta normal).
    email = venta.pop("_email", None)
    if email:
        try:
            await send_purchase_confirmation_email(
                app,
                email,
                {
                    "titulo": "Gracias por tu compra",
                    "fecha_compra": (
                        venta["fecha_venta"].isoformat() if venta.get("fecha_venta") else ""
                    ),
                    "productos": [
                        {
                            "nombre": item["nombre"],
                            "precio": item["precio_unitario"],
                            "cantidad": item["cantidad"],
                            "subtotal": item["subtotal"],
                        }
                        for item in venta["items"]
                    ],
                    "total": venta["total"],
                    "puntos_ganados": venta["puntos_ganados"],
                    "descuento_porcentaje": 0,
                    "descuento_monto": 0,
                    "codigo_compra": venta["codigo_unico"],
                },
            )
        except Exception as e:  # noqa: BLE001 - el correo nunca debe tumbar la operación
            print(f"[WARN] No se pudo enviar email de confirmación: {e}")

    return result


async def cancel_expired_reservations(app) -> None:
    """Marca como vencidas las reservas fuera de plazo y avisa a cada cliente."""
    rows = await fetch_all(
        app,
        """UPDATE reservas SET estado = 'vencida'
           WHERE estado = ANY($1::varchar[]) AND fecha_expiracion <= CURRENT_TIMESTAMP
           RETURNING id_cliente, codigo_reserva""",
        list(ACTIVE_STATES),
    )
    for row in rows:
        await events.send_to_client(app, row["id_cliente"], {
            "tipo": "reserva",
            "titulo": "Reserva vencida",
            "mensaje": f"Tu reserva {row['codigo_reserva']} venció sin retirarse.",
            "severidad": "advertencia",
            "accion": "/reservas",
            "datos": {"codigo_reserva": row["codigo_reserva"]},
        })
