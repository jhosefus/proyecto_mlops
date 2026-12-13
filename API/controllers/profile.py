"""Perfil propio del usuario: ver/editar sus datos, cambiar contraseña y foto.

Es el único módulo que permite a un usuario editar *sus propios* datos sin ser
administrador. Para editar a terceros se usan `users.py` (personal) y `clients.py`.
"""
from fastapi import HTTPException

from ..config.db import run_in_transaction
from ..config.security import hash_password, validate_password_strength, verify_password
from ..config.storage import upload_image
from ..models.schemas import CLIENT_PROFILE_FIELDS

# Columnas del perfil de recomendaciones (sólo tienen valor si el usuario es cliente).
_PROFILE_COLUMNS = ",\n                   ".join(f"c.{field}" for field in CLIENT_PROFILE_FIELDS)


async def get_my_profile(app, user_id: int) -> dict:
    """Ficha completa del usuario autenticado (persona + contacto + documento + rol)."""
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            f"""
            SELECT u.id_usuario, u.id_rol, r.nombre AS rol, u.email, u.estado,
                   u.ultimo_login, u.creado_en,
                   p.id_persona, p.nombre, p.apellido, p.fecha_nacimiento,
                   co.telefono, co.telefono_secundario, co.direccion, co.ciudad,
                   foto.url_foto_perfil AS foto_perfil,
                   d.tipo_documento, d.numero_documento, d.complemento,
                   c.id_cliente, c.puntos_fidelidad,
                   {_PROFILE_COLUMNS},
                   e.id_empleado, e.cargo, e.salario
            FROM usuarios u
            JOIN personas p ON p.id_persona = u.id_persona
            LEFT JOIN roles r ON r.id_rol = u.id_rol
            LEFT JOIN LATERAL (
                SELECT telefono, telefono_secundario, direccion, ciudad
                FROM contactos
                WHERE id_persona = p.id_persona
                ORDER BY es_principal DESC, id_contacto DESC
                LIMIT 1
            ) co ON TRUE
            LEFT JOIN LATERAL (
                SELECT url_foto_perfil
                FROM contactos
                WHERE id_persona = p.id_persona AND url_foto_perfil IS NOT NULL
                ORDER BY es_principal DESC, id_contacto DESC
                LIMIT 1
            ) foto ON TRUE
            LEFT JOIN LATERAL (
                SELECT tipo_documento, numero_documento, complemento
                FROM documentos_identidad
                WHERE id_persona = p.id_persona
                ORDER BY id_documento DESC
                LIMIT 1
            ) d ON TRUE
            LEFT JOIN clientes c ON c.id_persona = u.id_persona
            LEFT JOIN empleados e ON e.id_persona = u.id_persona
            WHERE u.id_usuario = $1
            """,
            user_id,
        )
    if not row:
        raise HTTPException(404, "usuario no encontrado")
    return dict(row)


async def update_my_profile(app, user_id: int, payload: dict) -> dict:
    """Actualiza los datos del propio usuario. Sólo toca lo que venga en el payload."""

    async def operation(conn):
        user = await conn.fetchrow(
            "SELECT id_usuario, id_persona FROM usuarios WHERE id_usuario = $1 FOR UPDATE",
            user_id,
        )
        if not user:
            raise HTTPException(404, "usuario no encontrado")
        person_id = user["id_persona"]

        # 1. Persona (nombre, apellido, fecha de nacimiento)
        persona_fields, persona_values = [], []
        for field in ("nombre", "apellido"):
            if payload.get(field) is not None:
                persona_fields.append(f"{field} = ${len(persona_values) + 1}")
                persona_values.append(payload[field])
        if "fecha_nacimiento" in payload:  # permite limpiar enviando null
            persona_fields.append(f"fecha_nacimiento = ${len(persona_values) + 1}")
            persona_values.append(payload["fecha_nacimiento"])
        if persona_fields:
            await conn.execute(
                f"UPDATE personas SET {', '.join(persona_fields)} WHERE id_persona = ${len(persona_values) + 1}",
                *persona_values,
                person_id,
            )

        # 2. Usuario (correo)
        if payload.get("email") is not None:
            try:
                await conn.execute(
                    "UPDATE usuarios SET email = $1 WHERE id_usuario = $2",
                    str(payload["email"]).strip().lower(),
                    user_id,
                )
            except Exception as exc:
                if getattr(exc, "sqlstate", "") == "23505":
                    raise HTTPException(409, "El correo electrónico ya está en uso") from exc
                raise

        # 3. Contacto principal (upsert)
        contact_fields = ("telefono", "telefono_secundario", "direccion", "ciudad")
        if any(payload.get(k) is not None for k in contact_fields):
            contact_id = await conn.fetchval(
                "SELECT id_contacto FROM contactos WHERE id_persona = $1 AND es_principal = TRUE",
                person_id,
            )
            if contact_id:
                updates, values = [], []
                for k in contact_fields:
                    if payload.get(k) is not None:
                        updates.append(f"{k} = ${len(values) + 1}")
                        values.append(payload[k])
                if updates:
                    await conn.execute(
                        f"UPDATE contactos SET {', '.join(updates)} WHERE id_contacto = ${len(values) + 1}",
                        *values,
                        contact_id,
                    )
            else:
                await conn.execute(
                    """
                    INSERT INTO contactos (id_persona, telefono, telefono_secundario, direccion, ciudad, es_principal)
                    VALUES ($1, $2, $3, $4, $5, TRUE)
                    """,
                    person_id,
                    payload.get("telefono"),
                    payload.get("telefono_secundario"),
                    payload.get("direccion"),
                    payload.get("ciudad"),
                )

        # 4. Documento de identidad (upsert)
        if payload.get("tipo_documento") and payload.get("numero_documento"):
            doc_id = await conn.fetchval(
                "SELECT id_documento FROM documentos_identidad WHERE id_persona = $1 ORDER BY id_documento DESC LIMIT 1",
                person_id,
            )
            if doc_id:
                await conn.execute(
                    "UPDATE documentos_identidad SET tipo_documento = $1, numero_documento = $2, complemento = $3 WHERE id_documento = $4",
                    payload["tipo_documento"],
                    payload["numero_documento"],
                    payload.get("complemento"),
                    doc_id,
                )
            else:
                await conn.execute(
                    "INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento, complemento) VALUES ($1, $2, $3, $4)",
                    person_id,
                    payload["tipo_documento"],
                    payload["numero_documento"],
                    payload.get("complemento"),
                )

        # 5. Perfil de recomendaciones (sólo si el usuario es cliente)
        profile_fields, profile_values = [], []
        for field in CLIENT_PROFILE_FIELDS:
            if field in payload:
                profile_fields.append(f"{field} = ${len(profile_values) + 1}")
                value = payload[field]
                if field in ("hipertension", "sensibilidad_cafeina", "afeccion_renal", "afeccion_hepatica",
                             "diabetes", "restriccion_azucar", "intolerancia_lactosa", "celiaquia",
                             "vegano", "vegetariano"):
                    value = int(value or 0)
                profile_values.append(value)
        client_id = None
        if profile_fields:
            client_id = await conn.fetchval(
                "SELECT id_cliente FROM clientes WHERE id_persona = $1",
                person_id,
            )
            if client_id:
                await conn.execute(
                    f"UPDATE clientes SET {', '.join(profile_fields)} WHERE id_cliente = ${len(profile_values) + 1}",
                    *profile_values,
                    client_id,
                )

        return client_id

    client_id = await run_in_transaction(app, operation)

    # El perfil cambió: invalidar recomendaciones cacheadas si es cliente.
    if client_id:
        from ..config.cache import invalidate_pattern
        await invalidate_pattern(app, f"ml:recommendations:client:{client_id}:*")

    return await get_my_profile(app, user_id)


async def change_my_password(app, user_id: int, current_password: str, new_password: str) -> dict:
    """Cambia la contraseña verificando primero la actual."""
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            "SELECT password_hash FROM usuarios WHERE id_usuario = $1",
            user_id,
        )
        if not row:
            raise HTTPException(404, "usuario no encontrado")

        if not verify_password(current_password, row["password_hash"]):
            raise HTTPException(400, "La contraseña actual es incorrecta.")

        if current_password == new_password:
            raise HTTPException(400, "La nueva contraseña debe ser diferente a la actual.")

        valid, msg = validate_password_strength(new_password)
        if not valid:
            raise HTTPException(400, msg)

        await conn.execute(
            "UPDATE usuarios SET password_hash = $1 WHERE id_usuario = $2",
            hash_password(new_password),
            user_id,
        )

    return {"status": "ok", "message": "Contraseña actualizada correctamente"}


async def save_persona_photo(app, person_id: int, file, owner_type: str, name: str) -> str:
    """Sube y guarda la foto de perfil en el contacto principal de una persona."""
    object_name = await upload_image(app, file, owner_type, name=name, role="profile_photo")
    async with app.state.db.acquire() as conn:
        updated = await conn.execute(
            "UPDATE contactos SET url_foto_perfil = $2 WHERE id_persona = $1",
            person_id,
            object_name,
        )
        if updated.split()[-1] == "0":
            await conn.execute(
                "INSERT INTO contactos (id_persona, url_foto_perfil, es_principal) VALUES ($1, $2, TRUE)",
                person_id,
                object_name,
            )
    return object_name


async def upload_my_profile_photo(app, user_id: int, file) -> dict:
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT u.id_persona, u.id_rol, p.nombre, p.apellido
            FROM usuarios u
            JOIN personas p ON p.id_persona = u.id_persona
            WHERE u.id_usuario = $1
            """,
            user_id,
        )
    if not row:
        raise HTTPException(404, "usuario no encontrado")

    owner = "clients" if row["id_rol"] == 4 else "employee"
    object_name = await save_persona_photo(
        app,
        row["id_persona"],
        file,
        owner,
        f"{row['nombre']}_{row['apellido']}",
    )
    return {"object_name": object_name, "message": "Foto de perfil actualizada correctamente"}
