from typing import Any, Dict, List

from ..config.db import run_in_transaction


async def list_categories(app) -> List[Dict[str, Any]]:
    pool = app.state.db
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id_categoria, nombre, descripcion
            FROM categorias
            ORDER BY id_categoria DESC
            """
        )

    return [
        {
            "id_categoria": row["id_categoria"],
            "nombre": row["nombre"],
            "descripcion": row["descripcion"],
        }
        for row in rows
    ]


async def create_category(app, payload: Dict[str, Any]) -> Dict[str, Any]:
    async def _operation(conn):
        row = await conn.fetchrow(
            """
            INSERT INTO categorias (nombre, descripcion)
            VALUES ($1, $2)
            RETURNING id_categoria, nombre, descripcion
            """,
            payload["nombre"],
            payload.get("descripcion"),
        )

        return {
            "id_categoria": row["id_categoria"],
            "nombre": row["nombre"],
            "descripcion": row["descripcion"],
        }

    return await run_in_transaction(app, _operation)
