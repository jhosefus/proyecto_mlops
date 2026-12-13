"""Ventas: descuento de stock, canje/acumulación de puntos y comprobante único.

El comprobante (`ventas.codigo_unico`) se persiste aquí para poder validarlo luego
(`validate_receipt`). El correo de confirmación se envía FUERA de la transacción:
mantener la conexión (y los bloqueos de lote/cliente) durante los hasta 10 s del
SMTP alargaba el tiempo de respuesta y bloqueaba ventas concurrentes.
"""
from __future__ import annotations

import json
from datetime import date, datetime
from decimal import Decimal

from fastapi import HTTPException

from ..config.cache import invalidate_pattern
from ..config.db import run_in_transaction
from ..config.email import send_purchase_confirmation_email
from ..controllers import reservas

# Proyección común de una venta: cliente/vendedor resueltos y los ítems agregados
# en una sola consulta (evita el N+1 al listar y valida el detalle en el mismo sitio).
_SALES_SELECT = """
    SELECT
        v.id_venta, v.id_cliente, v.id_empleado, v.fecha_venta,
        v.subtotal, v.descuento_porcentaje, v.descuento_monto,
        v.puntos_canjeados, v.puntos_ganados, v.total, v.metodo_pago,
        v.monto_recibido, v.cambio,
        v.codigo_unico,
        NULLIF(TRIM(CONCAT(pc.nombre, ' ', pc.apellido)), '') AS cliente,
        NULLIF(TRIM(CONCAT(pe.nombre, ' ', pe.apellido)), '') AS vendedor,
        COALESCE(json_agg(json_build_object(
            'id_lote', d.id_lote,
            'nombre', pr.nombre,
            'cantidad', d.cantidad,
            'precio_unitario', d.precio_unitario,
            'subtotal', d.subtotal
        ) ORDER BY d.id_detalle) FILTER (WHERE d.id_detalle IS NOT NULL), '[]'::json) AS items
    FROM ventas v
    LEFT JOIN clientes c USING (id_cliente)
    LEFT JOIN personas pc ON pc.id_persona = c.id_persona
    LEFT JOIN empleados e USING (id_empleado)
    LEFT JOIN personas pe ON pe.id_persona = e.id_persona
    LEFT JOIN detalle_ventas d USING (id_venta)
    LEFT JOIN lotes l USING (id_lote)
    LEFT JOIN productos pr USING (id_producto)
    {where}
    GROUP BY v.id_venta, pc.nombre, pc.apellido, pe.nombre, pe.apellido
    ORDER BY v.fecha_venta DESC
    {limit}
"""


def _to_float(value) -> float:
    return float(value) if value is not None else 0.0


def _a_decimal(value) -> Decimal:
    """Convierte un importe (float/Decimal/str) a Decimal con 2 decimales."""
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _serialize_sale(row) -> dict:
    """Normaliza una fila de `_SALES_SELECT` para la API (Decimal -> float, ítems)."""
    data = dict(row)
    items = data.get("items")
    if isinstance(items, str):  # asyncpg devuelve json/jsonb como texto
        items = json.loads(items)
    return {
        **data,
        "subtotal": _to_float(data.get("subtotal")),
        "descuento_monto": _to_float(data.get("descuento_monto")),
        "total": _to_float(data.get("total")),
        "monto_recibido": (
            _to_float(data["monto_recibido"]) if data.get("monto_recibido") is not None else None
        ),
        "cambio": _to_float(data["cambio"]) if data.get("cambio") is not None else None,
        "items": [
            {
                **item,
                "cantidad": int(item["cantidad"]),
                "precio_unitario": _to_float(item["precio_unitario"]),
                "subtotal": _to_float(item["subtotal"]),
            }
            for item in (items or [])
        ],
    }


def _formatear_codigo(id_venta: int, fecha, apellido: str | None) -> str:
    """Comprobante legible y único: BOL-YYYYMMDD-<3 letras>-<id_venta>."""
    cuando = fecha or datetime.now()
    prefijo = "".join((apellido or "CLI").split())[:3].upper() or "CLI"
    return f"BOL-{cuando.strftime('%Y%m%d')}-{prefijo}-{id_venta}"


def _validar_lineas(items, lotes: dict) -> tuple[Decimal, list[tuple[int, int]]]:
    """Valida stock/vigencia de cada línea y calcula subtotal y puntos.

    `lotes` mapea id_lote -> fila con cantidad_actual, fecha_vencimiento,
    precio_venta_base y puntos_por_unidad. Acumula lo pedido por lote para que dos
    líneas sobre el mismo lote no puedan exceder juntas las unidades disponibles.
    Lanza HTTPException 409 si un lote no existe, está vencido o no alcanza.
    """
    subtotal = Decimal("0")
    consumido: dict[int, int] = {}
    puntos_unidades: list[tuple[int, int]] = []
    for item in items:
        id_lote = item["id_lote"]
        lot = lotes.get(id_lote)
        if not lot or lot["fecha_vencimiento"] < date.today():
            raise HTTPException(409, f"El lote {id_lote} no está disponible o está vencido.")
        disponible = int(lot["cantidad_actual"]) - consumido.get(id_lote, 0)
        if disponible < item["cantidad"]:
            raise HTTPException(
                409,
                f"Stock insuficiente en el lote {id_lote}: quedan {max(disponible, 0)} unidades.",
            )
        consumido[id_lote] = consumido.get(id_lote, 0) + item["cantidad"]
        precio = Decimal(str(lot["precio_venta_base"]))
        item["precio_unitario"] = precio
        subtotal += Decimal(item["cantidad"]) * precio
        puntos_unidades.append((item["cantidad"], lot["puntos_por_unidad"]))
    return subtotal, puntos_unidades


async def list_sales(app, limit: int | None = None):
    """Ventas de todo el sistema (admin), con detalle de productos."""
    where = ""
    limit_sql = ""
    params: list = []
    if limit:
        params.append(limit)
        limit_sql = f"LIMIT ${len(params)}"
    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(_SALES_SELECT.format(where=where, limit=limit_sql), *params)
    return [_serialize_sale(r) for r in rows]


async def list_employee_sales(app, user_id: int):
    """Ventas registradas por el usuario autenticado (perfil de empleado)."""
    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(
            _SALES_SELECT.format(
                where=(
                    "WHERE e.id_empleado = (SELECT id_empleado FROM empleados "
                    "WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1))"
                ),
                limit="",
            ),
            user_id,
        )
    return [_serialize_sale(r) for r in rows]


async def validate_receipt(app, codigo: str) -> dict:
    """Valida un comprobante por su código único y devuelve la venta asociada."""
    codigo = (codigo or "").strip().upper()
    if not codigo:
        raise HTTPException(400, "Debes indicar el código del comprobante.")
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            _SALES_SELECT.format(where="WHERE UPPER(v.codigo_unico) = $1", limit=""),
            codigo,
        )
    if not row:
        raise HTTPException(404, "No se encontró una venta con ese código de comprobante.")
    return {"valido": True, "venta": _serialize_sale(row)}


async def create_sale(app, payload):
    """Crear una venta: descuenta stock, canjea puntos y acredita puntos nuevos.

    Lógica clave:
    - Los puntos se ganan por UNIDAD (productos.puntos_por_unidad, 5-10), no por monto.
    - El cliente puede canjear 100/200/300 puntos por 10%/20%/30% de descuento;
      el canje consume los puntos y se aplica al total de la venta.
    - El saldo de puntos nunca supera 1000 (el excedente no se acredita).
    - Si la venta no tiene cliente, no se canjean ni se otorgan puntos.
    - Se genera y persiste un código único de comprobante.
    """
    from ..controllers import loyalty

    async def operation(conn):
        id_cliente = payload.get("id_cliente")
        puntos_a_canjear = int(payload.get("puntos_a_canjear") or 0)

        if puntos_a_canjear and not id_cliente:
            raise HTTPException(400, "Solo un cliente identificado puede canjear puntos.")
        if not loyalty.canje_valido(puntos_a_canjear):
            raise HTTPException(
                422,
                "El canje debe ser de 100, 200 o 300 puntos (10%, 20% o 30%).",
            )

        # Bloquea la fila del cliente para calcular saldo, canje y tope sin carreras.
        saldo_actual = 0
        cliente = None
        if id_cliente:
            cliente = await conn.fetchrow(
                """
                SELECT c.puntos_fidelidad, p.nombre, p.apellido, u.email
                FROM clientes c
                JOIN personas p USING (id_persona)
                LEFT JOIN usuarios u USING (id_persona)
                WHERE c.id_cliente = $1
                FOR UPDATE OF c
                """,
                id_cliente,
            )
            if not cliente:
                raise HTTPException(404, "Cliente no encontrado.")
            saldo_actual = int(cliente["puntos_fidelidad"] or 0)

        if puntos_a_canjear > saldo_actual:
            raise HTTPException(
                409,
                f"Puntos insuficientes: tienes {saldo_actual} y quieres canjear {puntos_a_canjear}.",
            )

        # Una sola consulta para todos los lotes de la venta (antes: N+1 por línea).
        ids_lotes = [item["id_lote"] for item in payload["items"]]
        filas = await conn.fetch(
            """
            SELECT l.id_lote, l.cantidad_actual, l.fecha_vencimiento,
                   p.precio_venta_base, p.puntos_por_unidad, p.nombre AS producto_nombre
            FROM lotes l
            JOIN productos p USING (id_producto)
            WHERE l.id_lote = ANY($1::int[])
            FOR UPDATE OF l
            """,
            ids_lotes,
        )
        lotes = {fila["id_lote"]: fila for fila in filas}

        subtotal, puntos_unidades = _validar_lineas(payload["items"], lotes)

        descuento_porcentaje = loyalty.descuento_para_puntos(puntos_a_canjear)
        descuento_monto = loyalty.calcular_descuento_monto(subtotal, descuento_porcentaje)
        total = subtotal - descuento_monto

        # Puntos que esta venta hace ganar y cuántos se acreditan tras el canje.
        ganados_brutos = loyalty.calcular_puntos_ganados(puntos_unidades)
        saldo_tras_canje = max(0, saldo_actual - puntos_a_canjear)
        puntos_ganados = loyalty.puntos_a_acreditar(saldo_tras_canje, ganados_brutos)

        monto_rec = payload.get("monto_recibido")
        cambio_val = payload.get("cambio")
        monto_recibido = None
        cambio = None
        if monto_rec is not None:
            monto_recibido = Decimal(str(monto_rec))
            if cambio_val is not None:
                cambio = Decimal(str(cambio_val))
            else:
                cambio = max(Decimal("0.00"), monto_recibido - total)

        venta = await conn.fetchrow(
            """
            INSERT INTO ventas (
                id_cliente, id_empleado, subtotal, descuento_porcentaje,
                descuento_monto, puntos_canjeados, total, metodo_pago, puntos_ganados,
                monto_recibido, cambio
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING *
            """,
            id_cliente,
            payload.get("id_empleado"),
            subtotal,
            descuento_porcentaje,
            descuento_monto,
            puntos_a_canjear,
            total,
            payload["metodo_pago"],
            puntos_ganados,
            monto_recibido,
            cambio,
        )

        # Insertar detalles de venta (el trigger descuenta stock por cada línea)
        for item in payload["items"]:
            await conn.execute(
                """
                INSERT INTO detalle_ventas (id_venta, id_lote, cantidad, precio_unitario)
                VALUES ($1, $2, $3, $4)
                """,
                venta["id_venta"],
                item["id_lote"],
                item["cantidad"],
                item["precio_unitario"],
            )

        # Actualizar saldo de puntos y registrar movimientos
        nuevo_saldo = None
        if id_cliente:
            nuevo_saldo = saldo_tras_canje + puntos_ganados
            await conn.execute(
                "UPDATE clientes SET puntos_fidelidad = $1 WHERE id_cliente = $2",
                nuevo_saldo,
                id_cliente,
            )
            if puntos_a_canjear:
                await conn.execute(
                    """INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion)
                       VALUES ($1, $2, $3, 'CANJEADO')""",
                    id_cliente,
                    venta["id_venta"],
                    -puntos_a_canjear,
                )
            if puntos_ganados:
                await conn.execute(
                    """INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion)
                       VALUES ($1, $2, $3, 'GANADO')""",
                    id_cliente,
                    venta["id_venta"],
                    puntos_ganados,
                )

        # Persistir el comprobante único (depende de id_venta, por eso el UPDATE).
        codigo_unico = _formatear_codigo(
            venta["id_venta"],
            venta["fecha_venta"],
            cliente["apellido"] if cliente else None,
        )
        await conn.execute(
            "UPDATE ventas SET codigo_unico = $1 WHERE id_venta = $2",
            codigo_unico,
            venta["id_venta"],
        )

        return {
            "id_venta": venta["id_venta"],
            "fecha_venta": venta["fecha_venta"],
            "subtotal": float(subtotal),
            "descuento_porcentaje": descuento_porcentaje,
            "descuento_monto": float(descuento_monto),
            "puntos_canjeados": puntos_a_canjear,
            "total": float(venta["total"]),
            "metodo_pago": venta["metodo_pago"],
            "puntos_ganados": puntos_ganados,
            "puntos_fidelidad": nuevo_saldo,
            "codigo_unico": codigo_unico,
            "cliente": (
                f"{cliente['nombre']} {cliente['apellido']}".strip() if cliente else None
            ),
            # Dato interno para el correo; se elimina antes de responder.
            "_email": cliente["email"] if cliente else None,
            "items": [
                {
                    "nombre": lotes[item["id_lote"]]["producto_nombre"],
                    "cantidad": item["cantidad"],
                    "precio_unitario": float(item["precio_unitario"]),
                    "subtotal": float(item["cantidad"] * item["precio_unitario"]),
                }
                for item in payload["items"]
            ],
        }

    resultado = await run_in_transaction(app, operation)
    if not resultado or not resultado.get("id_venta"):
        return resultado

    # Fuera de la transacción: no retener la conexión ni los bloqueos durante el SMTP.
    await invalidate_pattern(app, "ml:recommendations:*")
    email = resultado.pop("_email", None)
    if email:
        try:
            await send_purchase_confirmation_email(
                app,
                email,
                {
                    "titulo": "Gracias por tu compra",
                    "fecha_compra": (
                        resultado["fecha_venta"].isoformat()
                        if resultado.get("fecha_venta")
                        else ""
                    ),
                    "productos": [
                        {
                            "nombre": item["nombre"],
                            "precio": item["precio_unitario"],
                            "cantidad": item["cantidad"],
                            "subtotal": item["subtotal"],
                        }
                        for item in resultado["items"]
                    ],
                    "total": resultado["total"],
                    "puntos_ganados": resultado["puntos_ganados"],
                    "descuento_porcentaje": resultado["descuento_porcentaje"],
                    "descuento_monto": resultado["descuento_monto"],
                    "codigo_compra": resultado["codigo_unico"],
                },
            )
        except Exception as e:  # noqa: BLE001 - el correo nunca debe tumbar la venta
            print(f"[WARN] No se pudo enviar email de confirmación: {e}")
    return resultado


async def update_sale(app, id_venta: int, payload):
    """Editar una venta existente (admin): reajusta stock y puntos de forma consistente.

    Como el trigger de stock sólo actúa en INSERT, la edición revierte primero las
    líneas anteriores (devuelve las unidades a sus lotes y al stock del producto),
    limpia los puntos que la venta había otorgado/canjeado y luego aplica la nueva
    versión por el mismo camino que `create_sale`. Todo ocurre en una transacción,
    así que una edición fallida no deja el inventario a medias.
    """
    from ..controllers import loyalty

    async def operation(conn):
        venta = await conn.fetchrow(
            "SELECT * FROM ventas WHERE id_venta = $1 FOR UPDATE", id_venta
        )
        if not venta:
            raise HTTPException(404, "Venta no encontrada.")

        nuevo_id_cliente = payload.get("id_cliente")
        puntos_a_canjear = int(payload.get("puntos_a_canjear") or 0)
        items = payload.get("items") or []

        if not items:
            raise HTTPException(400, "La venta debe tener al menos un producto.")
        if puntos_a_canjear and not nuevo_id_cliente:
            raise HTTPException(400, "Solo un cliente identificado puede canjear puntos.")
        if not loyalty.canje_valido(puntos_a_canjear):
            raise HTTPException(422, "El canje debe ser de 100, 200 o 300 puntos (10%, 20% o 30%).")

        id_cliente_previo = venta["id_cliente"]

        # 1) Revertir el stock de las líneas anteriores y borrarlas.
        lineas_previas = await conn.fetch(
            "SELECT id_lote, cantidad FROM detalle_ventas WHERE id_venta = $1", id_venta
        )
        for linea in lineas_previas:
            await conn.execute(
                "UPDATE lotes SET cantidad_actual = cantidad_actual + $1 WHERE id_lote = $2",
                linea["cantidad"],
                linea["id_lote"],
            )
            await conn.execute(
                """UPDATE productos SET stock_total = stock_total + $1
                   WHERE id_producto = (SELECT id_producto FROM lotes WHERE id_lote = $2)""",
                linea["cantidad"],
                linea["id_lote"],
            )
            await conn.execute(
                """INSERT INTO movimientos_inventario
                       (id_lote, id_empleado, tipo_movimiento, cantidad, motivo)
                   VALUES ($1, $2, 'ENTRADA', $3, $4)""",
                linea["id_lote"],
                venta["id_empleado"],
                linea["cantidad"],
                f"Reposición por edición de venta ID: {id_venta}",
            )
        await conn.execute("DELETE FROM detalle_ventas WHERE id_venta = $1", id_venta)

        # 2) Revertir los puntos que la venta anterior había movido y limpiar su historial.
        await conn.execute("DELETE FROM historial_puntos WHERE id_venta = $1", id_venta)
        if id_cliente_previo:
            await conn.execute(
                """UPDATE clientes
                       SET puntos_fidelidad = GREATEST(0, LEAST($3,
                               puntos_fidelidad - $1 + $2))
                     WHERE id_cliente = $4""",
                int(venta["puntos_ganados"] or 0),
                int(venta["puntos_canjeados"] or 0),
                loyalty.MAX_PUNTOS,
                id_cliente_previo,
            )

        # 3) Validar y calcular la nueva venta.
        cliente = None
        saldo_actual = 0
        if nuevo_id_cliente:
            cliente = await conn.fetchrow(
                """
                SELECT c.puntos_fidelidad, p.nombre, p.apellido, u.email
                FROM clientes c
                JOIN personas p USING (id_persona)
                LEFT JOIN usuarios u USING (id_persona)
                WHERE c.id_cliente = $1
                FOR UPDATE OF c
                """,
                nuevo_id_cliente,
            )
            if not cliente:
                raise HTTPException(404, "Cliente no encontrado.")
            saldo_actual = int(cliente["puntos_fidelidad"] or 0)

        if puntos_a_canjear > saldo_actual:
            raise HTTPException(
                409,
                f"Puntos insuficientes: tienes {saldo_actual} y quieres canjear {puntos_a_canjear}.",
            )

        ids_lotes = [item["id_lote"] for item in items]
        filas = await conn.fetch(
            """
            SELECT l.id_lote, l.cantidad_actual, l.fecha_vencimiento,
                   p.precio_venta_base, p.puntos_por_unidad, p.nombre AS producto_nombre
            FROM lotes l
            JOIN productos p USING (id_producto)
            WHERE l.id_lote = ANY($1::int[])
            FOR UPDATE OF l
            """,
            ids_lotes,
        )
        lotes = {fila["id_lote"]: fila for fila in filas}

        subtotal, puntos_unidades = _validar_lineas(items, lotes)
        descuento_porcentaje = loyalty.descuento_para_puntos(puntos_a_canjear)
        descuento_monto = loyalty.calcular_descuento_monto(subtotal, descuento_porcentaje)
        total = subtotal - descuento_monto
        ganados_brutos = loyalty.calcular_puntos_ganados(puntos_unidades)
        saldo_tras_canje = max(0, saldo_actual - puntos_a_canjear)
        puntos_ganados = loyalty.puntos_a_acreditar(saldo_tras_canje, ganados_brutos)

        # 4) Actualizar la cabecera de la venta.
        monto_rec = payload.get("monto_recibido")
        cambio_val = payload.get("cambio")
        monto_recibido = None
        cambio = None
        if monto_rec is not None:
            monto_recibido = Decimal(str(monto_rec))
            if cambio_val is not None:
                cambio = Decimal(str(cambio_val))
            else:
                cambio = max(Decimal("0.00"), monto_recibido - total)

        await conn.execute(
            """
            UPDATE ventas
               SET id_cliente = $1, subtotal = $2, descuento_porcentaje = $3,
                   descuento_monto = $4, puntos_canjeados = $5, total = $6,
                   metodo_pago = $7, puntos_ganados = $8,
                   monto_recibido = $9, cambio = $10
             WHERE id_venta = $11
            """,
            nuevo_id_cliente,
            subtotal,
            descuento_porcentaje,
            descuento_monto,
            puntos_a_canjear,
            total,
            payload["metodo_pago"],
            puntos_ganados,
            monto_recibido,
            cambio,
            id_venta,
        )

        # 5) Insertar las nuevas líneas (el trigger vuelve a descontar stock).
        for item in items:
            await conn.execute(
                """
                INSERT INTO detalle_ventas (id_venta, id_lote, cantidad, precio_unitario)
                VALUES ($1, $2, $3, $4)
                """,
                id_venta,
                item["id_lote"],
                item["cantidad"],
                item["precio_unitario"],
            )

        # 6) Aplicar los puntos nuevos.
        nuevo_saldo = None
        if nuevo_id_cliente:
            nuevo_saldo = saldo_tras_canje + puntos_ganados
            await conn.execute(
                "UPDATE clientes SET puntos_fidelidad = $1 WHERE id_cliente = $2",
                nuevo_saldo,
                nuevo_id_cliente,
            )
            if puntos_a_canjear:
                await conn.execute(
                    """INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion)
                       VALUES ($1, $2, $3, 'CANJEADO')""",
                    nuevo_id_cliente,
                    id_venta,
                    -puntos_a_canjear,
                )
            if puntos_ganados:
                await conn.execute(
                    """INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion)
                       VALUES ($1, $2, $3, 'GANADO')""",
                    nuevo_id_cliente,
                    id_venta,
                    puntos_ganados,
                )

        # 7) Regenerar el comprobante (el prefijo depende del apellido del cliente).
        codigo_unico = _formatear_codigo(
            id_venta,
            venta["fecha_venta"],
            cliente["apellido"] if cliente else None,
        )
        await conn.execute(
            "UPDATE ventas SET codigo_unico = $1 WHERE id_venta = $2",
            codigo_unico,
            id_venta,
        )

        return {
            "id_venta": id_venta,
            "fecha_venta": venta["fecha_venta"],
            "subtotal": float(subtotal),
            "descuento_porcentaje": descuento_porcentaje,
            "descuento_monto": float(descuento_monto),
            "puntos_canjeados": puntos_a_canjear,
            "total": float(total),
            "metodo_pago": payload["metodo_pago"],
            "puntos_ganados": puntos_ganados,
            "puntos_fidelidad": nuevo_saldo,
            "codigo_unico": codigo_unico,
            "cliente": (
                f"{cliente['nombre']} {cliente['apellido']}".strip() if cliente else None
            ),
            "items": [
                {
                    "id_lote": item["id_lote"],
                    "nombre": lotes[item["id_lote"]]["producto_nombre"],
                    "cantidad": item["cantidad"],
                    "precio_unitario": float(item["precio_unitario"]),
                    "subtotal": float(item["cantidad"] * item["precio_unitario"]),
                }
                for item in items
            ],
        }

    resultado = await run_in_transaction(app, operation)
    await invalidate_pattern(app, "ml:recommendations:*")
    return resultado


async def registrar_venta_reserva(
    conn,
    *,
    id_cliente: int,
    id_empleado: int | None,
    items: list[dict],
    metodo_pago: str = "efectivo",
    monto_recibido: Decimal | None = None,
    cambio: Decimal | None = None,
) -> dict:
    """Registra como venta real los productos de una reserva retirada.

    Debe invocarse DENTRO de una transacción (recibe la conexión del llamador) para
    que la retirada y la venta sean atómicas: si falta stock, la reserva no se marca
    como retirada. Reparte cada producto entre los lotes vigentes (FIFO por
    vencimiento), inserta la venta y su detalle (el trigger descuenta stock),
    acredita los puntos y genera el comprobante único.

    `monto_recibido` y `cambio` registran el cobro en efectivo (forma de venta,
    monto dado y devuelto). Si solo llega el monto recibido, el cambio se calcula
    como `monto_recibido - total`; nunca puede ser negativo.
    """
    from ..controllers import loyalty

    if not items:
        raise HTTPException(400, "La reserva no tiene productos para facturar.")

    # 1) Reparto FIFO de cada producto entre los lotes vigentes (bloqueados).
    lineas: list[dict] = []
    for item in items:
        restante = int(item["cantidad"])
        lotes = await conn.fetch(
            """SELECT l.id_lote, l.cantidad_actual, p.precio_venta_base,
                      p.puntos_por_unidad, p.nombre AS producto_nombre
               FROM lotes l
               JOIN productos p USING (id_producto)
               WHERE l.id_producto = $1 AND l.cantidad_actual > 0
                 AND l.fecha_vencimiento >= CURRENT_DATE
               ORDER BY l.fecha_vencimiento ASC, l.id_lote ASC
               FOR UPDATE OF l""",
            item["id_producto"],
        )
        for lote in lotes:
            if restante <= 0:
                break
            tomar = min(restante, int(lote["cantidad_actual"]))
            if tomar <= 0:
                continue
            lineas.append({
                "id_lote": int(lote["id_lote"]),
                "cantidad": tomar,
                "precio_unitario": lote["precio_venta_base"],
                "puntos_por_unidad": int(lote["puntos_por_unidad"] or 0),
                "producto_nombre": lote["producto_nombre"],
            })
            restante -= tomar
        if restante > 0:
            raise HTTPException(
                409,
                f"Stock insuficiente de «{item.get('producto_nombre') or 'un producto'}» "
                "para registrar la venta de la reserva.",
            )

    subtotal = sum(
        (Decimal(linea["cantidad"]) * Decimal(str(linea["precio_unitario"])) for linea in lineas),
        Decimal("0"),
    )
    total = subtotal
    puntos_unidades = [(linea["cantidad"], linea["puntos_por_unidad"]) for linea in lineas]

    # 2) Cobro: forma de venta, monto recibido y cambio entregado.
    monto_dec = _a_decimal(monto_recibido) if monto_recibido is not None else None
    cambio_dec = _a_decimal(cambio) if cambio is not None else None
    if monto_dec is not None and cambio_dec is None:
        cambio_dec = monto_dec - total
    if monto_dec is not None and monto_dec < total:
        raise HTTPException(422, "El monto recibido es menor al total de la venta.")
    if cambio_dec is not None and cambio_dec < 0:
        raise HTTPException(422, "El cambio no puede ser negativo.")

    # 3) Saldo del cliente (bloqueado) y puntos que acredita la venta.
    cliente = await conn.fetchrow(
        """SELECT c.puntos_fidelidad, p.nombre, p.apellido, u.email
           FROM clientes c
           JOIN personas p USING (id_persona)
           LEFT JOIN usuarios u USING (id_persona)
           WHERE c.id_cliente = $1
           FOR UPDATE OF c""",
        id_cliente,
    )
    if not cliente:
        raise HTTPException(404, "Cliente no encontrado.")
    saldo_actual = int(cliente["puntos_fidelidad"] or 0)
    ganados_brutos = loyalty.calcular_puntos_ganados(puntos_unidades)
    puntos_ganados = loyalty.puntos_a_acreditar(saldo_actual, ganados_brutos)

    # 4) Venta sin canje ni descuento (la reserva no maneja canje de puntos).
    venta = await conn.fetchrow(
        """INSERT INTO ventas (
               id_cliente, id_empleado, subtotal, descuento_porcentaje,
               descuento_monto, puntos_canjeados, total, metodo_pago, puntos_ganados,
               monto_recibido, cambio
           )
           VALUES ($1, $2, $3, 0, 0, 0, $4, $5, $6, $7, $8)
           RETURNING *""",
        id_cliente,
        id_empleado,
        subtotal,
        total,
        metodo_pago,
        puntos_ganados,
        monto_dec,
        cambio_dec,
    )

    # El trigger de `detalle_ventas` descuenta stock del lote y del producto.
    for linea in lineas:
        await conn.execute(
            """INSERT INTO detalle_ventas (id_venta, id_lote, cantidad, precio_unitario)
               VALUES ($1, $2, $3, $4)""",
            venta["id_venta"],
            linea["id_lote"],
            linea["cantidad"],
            linea["precio_unitario"],
        )

    # 5) Acreditar puntos y registrar el movimiento.
    nuevo_saldo = saldo_actual + puntos_ganados
    await conn.execute(
        "UPDATE clientes SET puntos_fidelidad = $1 WHERE id_cliente = $2",
        nuevo_saldo,
        id_cliente,
    )
    if puntos_ganados:
        await conn.execute(
            """INSERT INTO historial_puntos (id_cliente, id_venta, puntos, tipo_operacion)
               VALUES ($1, $2, $3, 'GANADO')""",
            id_cliente,
            venta["id_venta"],
            puntos_ganados,
        )

    # 6) Comprobante único (depende de id_venta).
    codigo_unico = _formatear_codigo(venta["id_venta"], venta["fecha_venta"], cliente["apellido"])
    await conn.execute(
        "UPDATE ventas SET codigo_unico = $1 WHERE id_venta = $2",
        codigo_unico,
        venta["id_venta"],
    )

    return {
        "id_venta": venta["id_venta"],
        "fecha_venta": venta["fecha_venta"],
        "codigo_unico": codigo_unico,
        "metodo_pago": metodo_pago,
        "subtotal": _to_float(subtotal),
        "total": _to_float(total),
        "monto_recibido": _to_float(monto_dec) if monto_dec is not None else None,
        "cambio": _to_float(cambio_dec) if cambio_dec is not None else None,
        "puntos_ganados": puntos_ganados,
        "puntos_fidelidad": nuevo_saldo,
        "cliente": f"{cliente['nombre']} {cliente['apellido']}".strip(),
        "items": [
            {
                "id_lote": linea["id_lote"],
                "nombre": linea["producto_nombre"],
                "cantidad": linea["cantidad"],
                "precio_unitario": _to_float(linea["precio_unitario"]),
                "subtotal": _to_float(
                    Decimal(linea["cantidad"]) * Decimal(str(linea["precio_unitario"]))
                ),
            }
            for linea in lineas
        ],
        # Dato interno para el correo; se elimina antes de responder.
        "_email": cliente["email"],
    }


async def create_reservation_from_sale(app, payload):
    """Crear una reserva como parte de una venta futura.

    Esto permite al cliente reservar productos y luego pagarlos.
    La reserva dura 2 días y no se le cargan puntos hasta la confirmación.
    """
    client_id = payload.get("client_id")
    product_id = payload.get("product_id")
    quantity = payload.get("quantity", 1)

    if not client_id or not product_id:
        raise HTTPException(400, "Faltan parámetros obligatorios: client_id, product_id")

    reserva = await reservas.create_reservation(app, client_id, product_id, quantity)

    return {
        "mensaje": "Reserva creada para futura compra",
        "reserva": reserva,
    }
