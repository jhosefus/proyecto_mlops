from fastapi import HTTPException

from ..config.cache import invalidate_pattern
from ..config.db import run_in_transaction
from ..config.email import send_temporary_password_email
from ..config.security import generate_secure_password, hash_password
from ..models.schemas import CLIENT_BINARY_FIELDS, CLIENT_PROFILE_FIELDS

# Columnas nuevas del perfil de restricciones, compartidas por lecturas y escrituras.
PROFILE_COLUMNS = ",\n                ".join(f"c.{field}" for field in CLIENT_PROFILE_FIELDS)


def _key(prefix: str, email: str) -> str:
    return f"auth:{prefix}:{email.strip().lower()}"


async def _invalidate_recommendation_cache(app, client_id: int) -> None:
    """La recomendación cacheada en Redis debe reflejar el perfil recién actualizado."""
    await invalidate_pattern(app, f"ml:recommendations:client:{client_id}:*")


async def list_clients(app, include_inactive: bool = False, query: str = ""):
    filter_conds = []
    params = []

    if not include_inactive:
        filter_conds.append("COALESCE(u.estado, TRUE) = TRUE")

    if query.strip():
        params.append(f"%{query.strip().lower()}%")
        idx = len(params)
        filter_conds.append(
            f"(LOWER(p.nombre || ' ' || p.apellido) LIKE ${idx} OR LOWER(COALESCE(u.email, '')) LIKE ${idx} OR LOWER(COALESCE(co.telefono, '')) LIKE ${idx})"
        )

    where_clause = f"WHERE {' AND '.join(filter_conds)}" if filter_conds else ""

    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(
            f"""
            SELECT
                c.id_cliente,
                c.puntos_fidelidad,
                c.creado_en,
                {PROFILE_COLUMNS},
                p.id_persona,
                p.nombre,
                p.apellido,
                p.fecha_nacimiento,
                u.id_usuario,
                u.email,
                COALESCE(u.estado, TRUE) AS estado,
                u.ultimo_login,
                co.telefono,
                co.telefono_secundario,
                co.direccion,
                co.ciudad,
                foto.url_foto_perfil AS foto_perfil,
                d.tipo_documento,
                d.numero_documento,
                d.complemento
            FROM clientes c
            JOIN personas p USING (id_persona)
            LEFT JOIN usuarios u USING (id_persona)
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
            {where_clause}
            ORDER BY c.id_cliente DESC
            """,
            *params,
        )
    return [dict(row) for row in rows]


async def get_client(app, client_id: int):
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            f"""
            SELECT
                c.id_cliente,
                c.puntos_fidelidad,
                c.creado_en,
                {PROFILE_COLUMNS},
                p.id_persona,
                p.nombre,
                p.apellido,
                p.fecha_nacimiento,
                u.id_usuario,
                u.email,
                COALESCE(u.estado, TRUE) AS estado,
                u.ultimo_login,
                co.telefono,
                co.telefono_secundario,
                co.direccion,
                co.ciudad,
                foto.url_foto_perfil AS foto_perfil,
                d.tipo_documento,
                d.numero_documento,
                d.complemento
            FROM clientes c
            JOIN personas p USING (id_persona)
            LEFT JOIN usuarios u USING (id_persona)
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
            WHERE c.id_cliente = $1
            """,
            client_id,
        )
    if not row:
        raise HTTPException(404, "Cliente no encontrado")
    return dict(row)


async def create_client(app, payload: dict):
    has_account = bool(payload.get("email") and str(payload.get("email")).strip())
    email = str(payload["email"]).strip().lower() if has_account else None
    temp_password = generate_secure_password(12) if has_account else None

    async def operation(conn):
        # 1. Crear persona
        person = await conn.fetchrow(
            """
            INSERT INTO personas (nombre, apellido, fecha_nacimiento)
            VALUES ($1, $2, $3)
            RETURNING id_persona
            """,
            payload["nombre"],
            payload["apellido"],
            payload.get("fecha_nacimiento"),
        )
        person_id = person["id_persona"]

        # 2. Crear usuario con rol Cliente (id_rol = 4) sólo si tiene cuenta
        user_id = None
        user_email = None
        user_estado = True
        if has_account and email and temp_password:
            user = await conn.fetchrow(
                """
                INSERT INTO usuarios (id_persona, id_rol, email, password_hash)
                VALUES ($1, 4, $2, $3)
                RETURNING id_usuario, email, estado
                """,
                person_id,
                email,
                hash_password(temp_password),
            )
            user_id = user["id_usuario"]
            user_email = user["email"]
            user_estado = user["estado"]

        # 3. Crear contacto si hay datos
        if any(payload.get(k) for k in ("telefono", "telefono_secundario", "direccion", "ciudad")):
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

        # 4. Crear documento si se proveyó
        if payload.get("tipo_documento") and payload.get("numero_documento"):
            await conn.execute(
                """
                INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento, complemento)
                VALUES ($1, $2, $3, $4)
                """,
                person_id,
                payload["tipo_documento"],
                payload["numero_documento"],
                payload.get("complemento"),
            )

        # 5. Crear cliente (restricciones con valores por defecto seguros: 0 / NULL)
        client = await conn.fetchrow(
            f"""
            INSERT INTO clientes (
                id_persona, puntos_fidelidad,
                hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica,
                diabetes, restriccion_azucar, intolerancia_lactosa, celiaquia,
                vegano, vegetariano, objetivo, imc, somatotipo, nivel_experiencia
            )
            VALUES (
                $1, $2,
                $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
            )
            RETURNING id_cliente, puntos_fidelidad, creado_en,
                hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica,
                diabetes, restriccion_azucar, intolerancia_lactosa, celiaquia,
                vegano, vegetariano, objetivo, imc, somatotipo, nivel_experiencia
            """,
            person_id,
            payload.get("puntos_fidelidad") or 0,
            *(
                int(payload.get(field) or 0)
                for field in CLIENT_BINARY_FIELDS
            ),
            payload.get("objetivo"),
            payload.get("imc"),
            payload.get("somatotipo"),
            payload.get("nivel_experiencia"),
        )

        return {
            "id_cliente": client["id_cliente"],
            "id_persona": person_id,
            "id_usuario": user_id,
            "nombre": payload["nombre"],
            "apellido": payload["apellido"],
            "email": user_email,
            "puntos_fidelidad": client["puntos_fidelidad"],
            "creado_en": client["creado_en"],
            "estado": user_estado,
            **{field: client[field] for field in CLIENT_PROFILE_FIELDS},
        }

    try:
        result = await run_in_transaction(app, operation)
    except Exception as exc:
        if getattr(exc, "sqlstate", "") == "23505":
            raise HTTPException(409, "El correo electrónico o documento ya se encuentra registrado") from exc
        raise

    if has_account and email and temp_password:
        # 1. Registrar estado y contraseña temporal en Redis hasta el primer inicio de sesión
        redis = getattr(app.state, "redis", None)
        if redis:
            try:
                await redis.set(_key("temp_pass", email), temp_password)
                await redis.set(_key("must_change_pass", email), "require_new_pass")
            except Exception as exc:
                print(f"[REDIS WARN] Error al registrar estado must_change_pass para cliente: {exc}")

        # 2. Enviar contraseña temporal al correo electrónico
        full_name = f"{payload['nombre']} {payload['apellido']}".strip()
        await send_temporary_password_email(email, temp_password, full_name)

    result["temp_password"] = temp_password
    result["must_change_password"] = True
    return result


async def update_client(app, client_id: int, payload: dict):
    async def operation(conn):
        client = await conn.fetchrow(
            """
            SELECT c.id_cliente, c.id_persona, u.id_usuario, u.email
            FROM clientes c
            JOIN personas p USING (id_persona)
            LEFT JOIN usuarios u USING (id_persona)
            WHERE c.id_cliente = $1
            FOR UPDATE OF c
            """,
            client_id,
        )
        if not client:
            raise HTTPException(404, "Cliente no encontrado")

        person_id = client["id_persona"]
        user_id = client["id_usuario"]

        # Actualizar personas
        persona_fields, persona_values = [], []
        if payload.get("nombre") is not None:
            persona_fields.append(f"nombre = ${len(persona_values)+1}")
            persona_values.append(payload["nombre"])
        if payload.get("apellido") is not None:
            persona_fields.append(f"apellido = ${len(persona_values)+1}")
            persona_values.append(payload["apellido"])
        if "fecha_nacimiento" in payload:
            persona_fields.append(f"fecha_nacimiento = ${len(persona_values)+1}")
            persona_values.append(payload["fecha_nacimiento"])
        if persona_fields:
            await conn.execute(
                f"UPDATE personas SET {', '.join(persona_fields)} WHERE id_persona = ${len(persona_values)+1}",
                *persona_values,
                person_id,
            )

        # Actualizar usuario (email y estado)
        user_fields, user_values = [], []
        if payload.get("email") is not None:
            user_fields.append(f"email = ${len(user_values)+1}")
            user_values.append(str(payload["email"]).lower())
        if payload.get("estado") is not None:
            user_fields.append(f"estado = ${len(user_values)+1}")
            user_values.append(payload["estado"])
        if user_fields and user_id:
            try:
                await conn.execute(
                    f"UPDATE usuarios SET {', '.join(user_fields)} WHERE id_usuario = ${len(user_values)+1}",
                    *user_values,
                    user_id,
                )
            except Exception as exc:
                if getattr(exc, "sqlstate", "") == "23505":
                    raise HTTPException(409, "El correo electrónico ya está en uso") from exc
                raise

        # Actualizar clientes (puntos_fidelidad)
        if payload.get("puntos_fidelidad") is not None:
            await conn.execute(
                "UPDATE clientes SET puntos_fidelidad = $1 WHERE id_cliente = $2",
                payload["puntos_fidelidad"],
                client_id,
            )

        # Actualizar restricciones clínicas/dietéticas y biométricos del perfil ML
        profile_fields, profile_values = [], []
        for field in CLIENT_BINARY_FIELDS:
            if payload.get(field) is not None:
                profile_fields.append(f"{field} = ${len(profile_values) + 1}")
                profile_values.append(int(payload[field]))
        for field in ("objetivo", "imc", "somatotipo", "nivel_experiencia"):
            if field in payload:  # permite limpiar el valor enviando null explícito
                profile_fields.append(f"{field} = ${len(profile_values) + 1}")
                profile_values.append(payload[field])
        if profile_fields:
            await conn.execute(
                f"UPDATE clientes SET {', '.join(profile_fields)} WHERE id_cliente = ${len(profile_values) + 1}",
                *profile_values,
                client_id,
            )

        # Actualizar o insertar contacto
        if any(payload.get(k) is not None for k in ("telefono", "telefono_secundario", "direccion", "ciudad")):
            has_contact = await conn.fetchval("SELECT id_contacto FROM contactos WHERE id_persona = $1 AND es_principal = TRUE", person_id)
            if has_contact:
                contact_updates, contact_vals = [], []
                for k in ("telefono", "telefono_secundario", "direccion", "ciudad"):
                    if payload.get(k) is not None:
                        contact_updates.append(f"{k} = ${len(contact_vals)+1}")
                        contact_vals.append(payload[k])
                if contact_updates:
                    await conn.execute(
                        f"UPDATE contactos SET {', '.join(contact_updates)} WHERE id_contacto = ${len(contact_vals)+1}",
                        *contact_vals,
                        has_contact,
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

        # Actualizar documento de identidad (mismo criterio que los listados: el más reciente)
        if payload.get("tipo_documento") and payload.get("numero_documento"):
            has_doc = await conn.fetchval(
                "SELECT id_documento FROM documentos_identidad WHERE id_persona = $1 ORDER BY id_documento DESC LIMIT 1",
                person_id,
            )
            try:
                if has_doc:
                    await conn.execute(
                        "UPDATE documentos_identidad SET tipo_documento = $1, numero_documento = $2, complemento = $3 WHERE id_documento = $4",
                        payload["tipo_documento"],
                        payload["numero_documento"],
                        payload.get("complemento"),
                        has_doc,
                    )
                else:
                    await conn.execute(
                        "INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento, complemento) VALUES ($1, $2, $3, $4)",
                        person_id,
                        payload["tipo_documento"],
                        payload["numero_documento"],
                        payload.get("complemento"),
                    )
            except Exception as exc:
                if getattr(exc, "sqlstate", "") == "23505":
                    raise HTTPException(409, "ese documento ya está registrado en otro cliente") from exc
                raise

        # Fin de la transacción: la lectura final se hace fuera (get_client usa otra conexión).

    try:
        await run_in_transaction(app, operation)
    finally:
        # El perfil cambió: la recomendación cacheada en Redis deja de ser válida.
        await _invalidate_recommendation_cache(app, client_id)

    # Lectura POST-commit: refleja los valores realmente persistidos.
    return await get_client(app, client_id)


async def deactivate_client(app, client_id: int):
    async def operation(conn):
        client = await conn.fetchrow(
            """
            SELECT c.id_cliente, u.id_usuario, u.estado
            FROM clientes c
            LEFT JOIN usuarios u USING (id_persona)
            WHERE c.id_cliente = $1
            FOR UPDATE OF c
            """,
            client_id,
        )
        if not client:
            raise HTTPException(404, "Cliente no encontrado")

        if not client["id_usuario"]:
            raise HTTPException(400, "El cliente no tiene un usuario asociado")

        new_status = not bool(client["estado"])
        await conn.execute("UPDATE usuarios SET estado = $1 WHERE id_usuario = $2", new_status, client["id_usuario"])

        action_msg = "activado" if new_status else "desactivado lógicamente"
        return {
            "id_cliente": client_id,
            "estado": new_status,
            "message": f"Cliente {action_msg} correctamente",
        }

    return await run_in_transaction(app, operation)


async def upload_client_profile_photo(app, client_id: int, file) -> dict:
    """Sube/cambia la foto de perfil de un cliente (la convierte a WebP)."""
    async with app.state.db.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT p.id_persona, p.nombre, p.apellido
            FROM clientes c
            JOIN personas p USING (id_persona)
            WHERE c.id_cliente = $1
            """,
            client_id,
        )
    if not row:
        raise HTTPException(404, "Cliente no encontrado")

    from .profile import save_persona_photo

    object_name = await save_persona_photo(
        app,
        row["id_persona"],
        file,
        "clients",
        f"{row['nombre']}_{row['apellido']}",
    )
    return {"object_name": object_name, "message": "Foto de perfil del cliente actualizada correctamente"}
