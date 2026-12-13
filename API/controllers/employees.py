from typing import Any, Dict, List, Optional

from fastapi import HTTPException

from ..config.db import run_in_transaction
from ..config.storage import upload_file, upload_image

# El esquema real de `empleados` es (id_empleado, id_persona, cargo, salario, ...):
# no guarda `id_usuario` ni el nombre. El nombre/apellido viven en `personas` y el
# email en `usuarios`, ambos enlazados por `id_persona`. La foto de perfil se guarda
# en `contactos.url_foto_perfil` (migración 003).
_EMPLOYEE_SELECT = """
    SELECT e.id_empleado,
           u.id_usuario,
           u.id_rol,
           p.nombre,
           p.apellido,
           e.cargo,
           e.salario,
           u.email,
           co.url_foto_perfil AS foto_perfil,
           d.id_documento, d.tipo_documento, d.numero_documento, d.complemento
    FROM empleados e
    JOIN personas p ON p.id_persona = e.id_persona
    LEFT JOIN usuarios u ON u.id_persona = e.id_persona
    LEFT JOIN LATERAL (
        SELECT url_foto_perfil
        FROM contactos
        WHERE id_persona = p.id_persona AND url_foto_perfil IS NOT NULL
        ORDER BY es_principal DESC, id_contacto DESC
        LIMIT 1
    ) co ON TRUE
    LEFT JOIN LATERAL (
        SELECT id_documento, tipo_documento, numero_documento, complemento
        FROM documentos_identidad
        WHERE id_persona = p.id_persona
        ORDER BY id_documento DESC
        LIMIT 1
    ) d ON TRUE
"""


def _serialize_employee(row) -> Dict[str, Any]:
    return {
        "id_empleado": row["id_empleado"],
        "id_usuario": row["id_usuario"],
        "id_rol": row["id_rol"],
        "nombre": row["nombre"],
        "apellido": row["apellido"],
        "cargo": row["cargo"],
        "salario": float(row["salario"]),
        "email": row["email"],
        "foto_perfil": row["foto_perfil"],
        "documento": {
            "id_documento": row["id_documento"],
            "tipo_documento": row["tipo_documento"],
            "numero_documento": row["numero_documento"],
            "complemento": row["complemento"],
        } if row["id_documento"] else None,
    }


async def list_employees(app) -> List[Dict[str, Any]]:
    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(
            f"{_EMPLOYEE_SELECT} ORDER BY e.id_empleado DESC"
        )

    return [_serialize_employee(row) for row in rows]


async def _persona_de_empleado(conn, employee_id: int):
    """Devuelve (id_persona, nombre, apellido) del empleado o None."""
    return await conn.fetchrow(
        """
        SELECT p.id_persona, p.nombre, p.apellido
        FROM empleados e
        JOIN personas p ON p.id_persona = e.id_persona
        WHERE e.id_empleado = $1
        """,
        employee_id,
    )


async def create_employee(app, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Inserta una fila en `empleados` para una persona existente.

    Nota: el alta normal de personal pasa por `auth.register_user`, que ya crea la
    fila de `empleados` cuando el rol es 1/2/3. Este helper sólo se usa si se
    necesita crear el perfil de empleado por separado (requiere `id_persona`).
    """
    async def _operation(conn):
        person = await conn.fetchrow(
            "SELECT id_persona FROM personas WHERE id_persona = $1",
            payload["id_persona"],
        )
        if not person:
            raise ValueError("persona no encontrada")

        row = await conn.fetchrow(
            """
            INSERT INTO empleados (id_persona, cargo, salario)
            VALUES ($1, $2, $3)
            RETURNING id_empleado, id_persona, cargo, salario
            """,
            payload["id_persona"],
            payload.get("cargo", "staff"),
            payload.get("salario", 0),
        )

        return {
            "id_empleado": row["id_empleado"],
            "id_persona": row["id_persona"],
            "nombre": payload.get("nombre", ""),
            "apellido": payload.get("apellido", ""),
            "cargo": row["cargo"],
            "salario": float(row["salario"]),
        }

    return await run_in_transaction(app, _operation)


async def _registrar_documento(conn, id_persona: int, doc_type: str, doc_number: Optional[str], doc_complement: Optional[str]) -> None:
    """Registra/actualiza el documento de identidad de una persona (uno por persona).

    Si no hay número NO se crea registro: las filas con número vacío tapaban el CI
    real en los listados (que leen el documento más reciente).
    """
    if not (doc_number or "").strip():
        return

    doc_id = await conn.fetchval(
        "SELECT id_documento FROM documentos_identidad WHERE id_persona = $1 ORDER BY id_documento DESC LIMIT 1",
        id_persona,
    )
    try:
        if doc_id:
            await conn.execute(
                "UPDATE documentos_identidad SET tipo_documento = $1, numero_documento = $2, complemento = $3 WHERE id_documento = $4",
                doc_type,
                doc_number,
                doc_complement,
                doc_id,
            )
        else:
            await conn.execute(
                "INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento, complemento) VALUES ($1, $2, $3, $4)",
                id_persona,
                doc_type,
                doc_number,
                doc_complement,
            )
    except Exception as exc:
        if getattr(exc, "sqlstate", "") == "23505":
            raise HTTPException(409, "ese documento ya está registrado en otra persona") from exc
        raise


async def create_employee_with_doc(
    app,
    payload: Dict[str, Any],
    doc_file: Optional[object] = None,
    doc_type: str = "CI",
    doc_number: Optional[str] = None,
    doc_complement: Optional[str] = None,
) -> Dict[str, Any]:
    """Adjunta el documento de identidad al empleado recién creado.

    `auth.register_user` ya crea la persona, el usuario y la fila de `empleados`,
    así que aquí NO se vuelve a insertar el empleado: sólo se sube el documento y
    se registra en `documentos_identidad`. `payload["id_usuario"]` resuelve la
    persona asociada.
    """
    async with app.state.db.acquire() as conn:
        id_persona = await conn.fetchval(
            "SELECT id_persona FROM usuarios WHERE id_usuario = $1",
            payload.get("id_usuario"),
        )
        if not id_persona:
            raise HTTPException(404, "Usuario del empleado no encontrado")

        result: Dict[str, Any] = {
            "id_usuario": payload.get("id_usuario"),
            "nombre": payload.get("nombre", ""),
            "apellido": payload.get("apellido", ""),
            "documento_url": None,
        }

        if not doc_file:
            return result

        try:
            object_name = await upload_file(
                app,
                doc_file,
                "employee",
                name=f"{payload.get('nombre', '')}_{payload.get('apellido', '')}",
                role=f"documento_{doc_type}",
            )
            await _registrar_documento(conn, id_persona, doc_type, doc_number, doc_complement)
            result["documento_url"] = object_name
        except Exception as exc:
            # No fallar la creación del empleado si falla la subida del documento
            print(f"[WARN] No se pudo subir documento del empleado: {exc}")
            result["documento_error"] = str(exc)

    return result


async def upload_employee_document(
    app,
    employee_id: int,
    doc_file: object,
    doc_type: str = "CI",
    doc_number: Optional[str] = None,
    doc_complement: Optional[str] = None,
) -> Dict[str, Any]:
    """Sube un documento para un empleado existente (imágenes -> WebP)."""
    async with app.state.db.acquire() as conn:
        row = await _persona_de_empleado(conn, employee_id)
        if not row:
            raise HTTPException(404, "Empleado no encontrado")

        id_persona = row["id_persona"]
        nombre = row["nombre"]
        apellido = row["apellido"]

        object_name = await upload_file(
            app,
            doc_file,
            "employee",
            name=f"{nombre}_{apellido}",
            role=f"documento_{doc_type}",
        )
        await _registrar_documento(conn, id_persona, doc_type, doc_number, doc_complement)

    return {
        "object_name": object_name,
        "message": "Documento subido y registrado correctamente",
    }


async def get_employee_document(app, employee_id: int) -> Optional[Dict[str, Any]]:
    """Obtiene la información del documento de identidad de un empleado."""
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT d.id_documento, d.tipo_documento, d.numero_documento, d.complemento
            FROM empleados e
            JOIN personas p ON p.id_persona = e.id_persona
            LEFT JOIN documentos_identidad d ON d.id_persona = p.id_persona
            WHERE e.id_empleado = $1
            ORDER BY d.id_documento DESC
            LIMIT 1
            """,
            employee_id,
        )
        if not row or not row["id_documento"]:
            return None
        return dict(row)


async def upload_employee_profile_photo(
    app,
    employee_id: int,
    photo_file: object,
) -> Dict[str, Any]:
    """Sube una foto de perfil para un empleado (se convierte a WebP)."""
    async with app.state.db.acquire() as conn:
        row = await _persona_de_empleado(conn, employee_id)
        if not row:
            raise HTTPException(404, "Empleado no encontrado")

        id_persona = row["id_persona"]
        nombre = row["nombre"]
        apellido = row["apellido"]

        object_name = await upload_image(
            app,
            photo_file,
            "employee",
            name=f"{nombre}_{apellido}",
            role="profile_photo",
        )

        # `contactos.id_persona` no es único, así que no hay ON CONFLICT posible:
        # se actualizan los contactos existentes y, si no hay ninguno, se crea uno.
        updated = await conn.execute(
            "UPDATE contactos SET url_foto_perfil = $2 WHERE id_persona = $1",
            id_persona,
            object_name,
        )
        if updated.split()[-1] == "0":
            await conn.execute(
                "INSERT INTO contactos (id_persona, url_foto_perfil, es_principal) VALUES ($1, $2, TRUE)",
                id_persona,
                object_name,
            )

    return {
        "object_name": object_name,
        "message": "Foto de perfil subida y convertida a WebP correctamente",
    }


async def get_employee_profile_photo(app, employee_id: int) -> Optional[str]:
    """Obtiene la URL de la foto de perfil de un empleado."""
    async with app.state.db.acquire() as conn:
        return await conn.fetchval(
            """
            SELECT co.url_foto_perfil
            FROM empleados e
            JOIN personas p ON p.id_persona = e.id_persona
            LEFT JOIN contactos co ON co.id_persona = p.id_persona
            WHERE e.id_empleado = $1 AND co.url_foto_perfil IS NOT NULL
            ORDER BY co.es_principal DESC, co.id_contacto DESC
            LIMIT 1
            """,
            employee_id,
        )
