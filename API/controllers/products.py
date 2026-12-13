from ..config.db import run_in_transaction


async def list_products(app):
    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT
                p.id_producto,
                p.id_categoria,
                p.codigo_sku,
                p.nombre,
                p.descripcion,
                p.precio_venta_base,
                p.puntos_por_unidad,
                p.stock_total,
                p.url_imagen,
                c.nombre AS categoria
            FROM productos p
            LEFT JOIN categorias c USING (id_categoria)
            ORDER BY p.id_producto DESC
            """
        )
    return [
        {
            **dict(r),
            "precio_venta_base": float(r["precio_venta_base"]),
        }
        for r in rows
    ]


async def create_product(app, payload):
    async def operation(conn):
        row = await conn.fetchrow(
            """
            INSERT INTO productos (
                id_categoria,
                codigo_sku,
                nombre,
                descripcion,
                precio_venta_base,
                puntos_por_unidad,
                stock_total,
                url_imagen
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *
            """,
            payload.get("id_categoria"),
            payload["codigo_sku"],
            payload["nombre"],
            payload.get("descripcion"),
            payload["precio_venta_base"],
            payload.get("puntos_por_unidad", 5),
            payload.get("stock_total", 0),
            payload.get("url_imagen"),
        )
        return {
            **dict(row),
            "precio_venta_base": float(row["precio_venta_base"]),
        }

    return await run_in_transaction(app, operation)


async def get_product(app, product_id: int):
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT
                p.id_producto,
                p.id_categoria,
                p.codigo_sku,
                p.nombre,
                p.descripcion,
                p.precio_venta_base,
                p.puntos_por_unidad,
                p.stock_total,
                p.url_imagen,
                c.nombre AS categoria
            FROM productos p
            LEFT JOIN categorias c USING (id_categoria)
            WHERE p.id_producto = $1
            """,
            product_id,
        )
    if not row:
        return None
    return {
        **dict(row),
        "precio_venta_base": float(row["precio_venta_base"]),
    }


async def update_product(app, product_id: int, payload: dict):
    if not payload:
        return await get_product(app, product_id)

    fields = []
    values = []
    for idx, (k, v) in enumerate(payload.items(), start=1):
        fields.append(f"{k} = ${idx}")
        values.append(v)
    values.append(product_id)

    async def operation(conn):
        row = await conn.fetchrow(
            f"""
            UPDATE productos
            SET {', '.join(fields)}
            WHERE id_producto = ${len(values)}
            RETURNING *
            """,
            *values,
        )
        if not row:
            return None
        return {
            **dict(row),
            "precio_venta_base": float(row["precio_venta_base"]),
        }

    return await run_in_transaction(app, operation)


async def delete_product(app, product_id: int):
    async def operation(conn):
        row = await conn.fetchrow(
            "DELETE FROM productos WHERE id_producto = $1 RETURNING id_producto",
            product_id,
        )
        return bool(row)

    return await run_in_transaction(app, operation)
