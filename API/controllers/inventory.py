from fastapi import HTTPException

from ..config.cache import invalidate_pattern
from ..config.db import run_in_transaction


async def create_lot(app, payload, employee_id=None):
    async def operation(conn):
        product = await conn.fetchrow(
            """
            SELECT id_producto
            FROM productos
            WHERE id_producto = $1
            FOR UPDATE
            """,
            payload["id_producto"],
        )
        if not product:
            raise HTTPException(404, "producto no encontrado")

        lot = await conn.fetchrow(
            """
            INSERT INTO lotes (
                id_producto,
                id_compra,
                codigo_lote,
                fecha_vencimiento,
                cantidad_inicial,
                cantidad_actual,
                precio_costo_unitario
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
            """,
            payload["id_producto"],
            payload.get("id_compra"),
            payload["codigo_lote"],
            payload["fecha_vencimiento"],
            payload["cantidad_inicial"],
            payload["cantidad_actual"],
            payload["precio_costo_unitario"],
        )

        await conn.execute(
            """
            UPDATE productos
            SET stock_total = stock_total + $1
            WHERE id_producto = $2
            """,
            lot["cantidad_actual"],
            lot["id_producto"],
        )

        await conn.execute(
            """
            INSERT INTO movimientos_inventario (
                id_lote,
                id_empleado,
                tipo_movimiento,
                cantidad,
                motivo
            )
            VALUES ($1, $2, 'ENTRADA', $3, 'Alta de lote')
            """,
            lot["id_lote"],
            employee_id,
            lot["cantidad_actual"],
        )

        return dict(lot)

    lot = await run_in_transaction(app, operation)
    # Un lote nuevo puede volver a hacer vendible un producto que la caché daba por
    # agotado: hay que invalidar DESPUÉS del commit, no dentro de la transacción.
    await invalidate_pattern(app, "ml:recommendations:*")
    return lot
