import secrets
import string

from fastapi import HTTPException

from ..config.db import run_in_transaction
from ..config.email import send_mfa_email, send_temporary_password_email
from ..config.security import (
    create_access_token,
    generate_secure_password,
    hash_password,
    validate_password_strength,
    verify_password,
)
from ..config.settings import settings

ROLE_NAMES = {
    1: "administrador",
    2: "cajas",
    3: "inventario",
    4: "cliente",
}


def _key(prefix: str, email: str) -> str:
    return f"auth:{prefix}:{email.strip().lower()}"


async def register_user(app, payload: dict) -> dict:
    temp_password = generate_secure_password(12)
    email = str(payload["email"]).strip().lower()

    async def operation(conn):
        return await register_user_in_connection(conn, payload, temp_password)

    try:
        result = await run_in_transaction(app, operation)
    except Exception as exc:
        if getattr(exc, "sqlstate", "") == "23505":
            raise HTTPException(409, "correo o persona ya registrada") from exc
        raise

    # 1. Registrar estado y contraseña temporal en Redis hasta el primer inicio de sesión
    redis = getattr(app.state, "redis", None)
    if redis:
        try:
            await redis.set(_key("temp_pass", email), temp_password)
            await redis.set(_key("must_change_pass", email), "require_new_pass")
        except Exception as exc:
            print(f"[REDIS WARN] Error al registrar estado must_change_pass: {exc}")

    # 2. Enviar contraseña temporal al correo electrónico registrado
    recipient_name = f"{payload.get('nombre', '')} {payload.get('apellido', '')}".strip()
    await send_temporary_password_email(email, temp_password, recipient_name)

    result["temp_password"] = temp_password
    result["must_change_password"] = True
    return result


async def register_client_during_purchase(app, payload: dict) -> dict:
    """
    Registra un cliente durante una compra con datos mínimos:
    - nombre, apellido (requeridos)
    - email O telefono (al menos uno requerido)
    - Genera contraseña temporal y la envía por email
    - Crea cliente con rol 4 y perfil vacío para ML
    """
    temp_password = generate_secure_password(12)
    email = str(payload.get("email", "")).strip().lower() if payload.get("email") else None
    telefono = payload.get("telefono", "").strip() if payload.get("telefono") else None
    
    if not email and not telefono:
        raise HTTPException(400, "Se requiere al menos email o teléfono")
    
    if not payload.get("nombre") or not payload.get("apellido"):
        raise HTTPException(400, "Nombre y apellido son requeridos")

    async def operation(conn):
        # 1. Crear persona
        person = await conn.fetchrow(
            """
            INSERT INTO personas (nombre, apellido, fecha_nacimiento)
            VALUES ($1, $2, NULL)
            RETURNING id_persona
            """,
            payload["nombre"],
            payload["apellido"],
        )
        person_id = person["id_persona"]

        # 2. Crear usuario con rol Cliente (id_rol = 4)
        # Usar email si existe, sino generar uno temporal basado en teléfono
        user_email = email or f"cliente_{person_id}_{telefono}@bolfitness.local"
        user = await conn.fetchrow(
            """
            INSERT INTO usuarios (id_persona, id_rol, email, password_hash)
            VALUES ($1, 4, $2, $3)
            RETURNING id_usuario, email, estado
            """,
            person_id,
            user_email,
            hash_password(temp_password),
        )

        # 3. Crear contacto con teléfono/dirección si se proveyó
        if telefono or payload.get("direccion") or payload.get("ciudad"):
            await conn.execute(
                """
                INSERT INTO contactos (id_persona, telefono, direccion, ciudad, es_principal)
                VALUES ($1, $2, $3, $4, TRUE)
                """,
                person_id,
                telefono,
                payload.get("direccion"),
                payload.get("ciudad"),
            )

        # 4. Crear cliente con perfil ML vacío (valores por defecto 0/NULL)
        from ..models.schemas import CLIENT_BINARY_FIELDS, CLIENT_PROFILE_FIELDS
        
        client = await conn.fetchrow(
            f"""
            INSERT INTO clientes (
                id_persona, puntos_fidelidad,
                hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica,
                diabetes, restriccion_azucar, intolerancia_lactosa, celiaquia,
                vegano, vegetariano, objetivo, imc, somatotipo, nivel_experiencia
            )
            VALUES (
                $1, 0,
                $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15
            )
            RETURNING id_cliente, puntos_fidelidad, creado_en,
                hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica,
                diabetes, restriccion_azucar, intolerancia_lactosa, celiaquia,
                vegano, vegetariano, objetivo, imc, somatotipo, nivel_experiencia
            """,
            person_id,
            *(
                0
                for _ in CLIENT_BINARY_FIELDS
            ),
            None, None, None, None,  # objetivo, imc, somatotipo, nivel_experiencia
        )

        return {
            "id_cliente": client["id_cliente"],
            "id_persona": person_id,
            "id_usuario": user["id_usuario"],
            "nombre": payload["nombre"],
            "apellido": payload["apellido"],
            "email": user["email"],
            "puntos_fidelidad": client["puntos_fidelidad"],
            "creado_en": client["creado_en"],
            "estado": user["estado"],
            **{field: client[field] for field in CLIENT_PROFILE_FIELDS},
        }

    try:
        result = await run_in_transaction(app, operation)
    except Exception as exc:
        if getattr(exc, "sqlstate", "") == "23505":
            raise HTTPException(409, "El correo electrónico o teléfono ya se encuentra registrado") from exc
        raise

    # Registrar estado en Redis para primer login
    redis = getattr(app.state, "redis", None)
    if redis and email:
        try:
            await redis.set(_key("temp_pass", email), temp_password)
            await redis.set(_key("must_change_pass", email), "require_new_pass")
            # Marcar que necesita completar perfil en primer login
            await redis.set(_key("must_complete_profile", email), "true")
        except Exception as exc:
            print(f"[REDIS WARN] Error al registrar estado onboarding: {exc}")

    # Enviar contraseña temporal por email si hay email real (no temporal)
    if email and not email.endswith("@bolfitness.local"):
        recipient_name = f"{payload['nombre']} {payload['apellido']}".strip()
        await send_temporary_password_email(email, temp_password, recipient_name)
    elif telefono:
        # Si solo hay teléfono, loguear la contraseña temporal (en producción se enviaría SMS)
        print(f"[INFO] Contraseña temporal para cliente {telefono}: {temp_password}")

    result["temp_password"] = temp_password
    result["must_change_password"] = True
    result["must_complete_profile"] = True
    return result


async def register_user_in_connection(conn, payload: dict, temp_password: str | None = None) -> dict:
    role_id = payload["id_rol"]
    raw_pass = temp_password or payload.get("password") or generate_secure_password(12)
    email = str(payload["email"]).strip().lower()

    person = await conn.fetchrow(
        """INSERT INTO personas(nombre, apellido, fecha_nacimiento)
           VALUES ($1, $2, $3) RETURNING id_persona""",
        payload["nombre"],
        payload["apellido"],
        payload.get("fecha_nacimiento"),
    )
    user = await conn.fetchrow(
        """INSERT INTO usuarios(id_persona, id_rol, email, password_hash)
           VALUES ($1, $2, $3, $4) RETURNING id_usuario, email, id_rol, estado""",
        person["id_persona"],
        role_id,
        email,
        hash_password(raw_pass),
    )
    if payload.get("telefono"):
        await conn.execute(
            "INSERT INTO contactos(id_persona, telefono, direccion, ciudad) VALUES ($1, $2, $3, $4)",
            person["id_persona"],
            payload["telefono"],
            payload.get("direccion"),
            payload.get("ciudad"),
        )
    if payload.get("tipo_documento") and payload.get("numero_documento"):
        await conn.execute(
            """
            INSERT INTO documentos_identidad (id_persona, tipo_documento, numero_documento, complemento)
            VALUES ($1, $2, $3, $4)
            """,
            person["id_persona"],
            payload["tipo_documento"],
            payload["numero_documento"],
            payload.get("complemento"),
        )
    if role_id == 4:
        await conn.execute(
            "INSERT INTO clientes(id_persona, puntos_fidelidad) VALUES ($1, $2)",
            person["id_persona"],
            payload.get("puntos_fidelidad") or 0,
        )
    elif role_id in {1, 2, 3}:
        await conn.execute(
            "INSERT INTO empleados(id_persona, cargo, salario) VALUES ($1, $2, $3)",
            person["id_persona"],
            payload.get("cargo") or ROLE_NAMES[role_id],
            payload.get("salario") or 0,
        )

    return {
        "id_usuario": user["id_usuario"],
        "email": user["email"],
        "id_rol": role_id,
        "rol": ROLE_NAMES[role_id],
        "estado": user["estado"],
    }


async def login_user(app, email: str, password: str) -> dict:
    email = email.strip().lower()
    redis = getattr(app.state, "redis", None)
    lock = _key("lock", email)

    if redis:
        try:
            if await redis.exists(lock):
                raise HTTPException(429, "cuenta bloqueada: espere 15 minutos")
        except HTTPException:
            raise
        except Exception:
            pass

    async with app.state.db.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT u.id_usuario, u.email, u.password_hash, u.estado, u.id_rol, r.nombre AS rol
            FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            WHERE u.email = $1
            """,
            email,
        )

    if not user or not user["estado"] or not verify_password(password, user["password_hash"]):
        if redis:
            try:
                attempts = await redis.incr(_key("attempts", email))
                if attempts == 1:
                    await redis.expire(_key("attempts", email), 900)
                if attempts >= 5:
                    await redis.set(lock, "1", ex=900)
                    await redis.delete(_key("attempts", email))
                    raise HTTPException(429, "cuenta bloqueada: espere 15 minutos")
            except HTTPException:
                raise
            except Exception:
                pass
        raise HTTPException(401, "credenciales inválidas")

    if redis:
        try:
            await redis.delete(_key("attempts", email))
        except Exception:
            pass

    code = "".join(secrets.choice(string.ascii_uppercase + string.digits) for _ in range(5))
    if redis:
        try:
            await redis.set(_key("mfa", email), f"{user['id_usuario']}:{code}", ex=settings.mfa_ttl_seconds)
        except Exception:
            pass

    await send_mfa_email(email, code)

    return {
        "message": "código MFA enviado",
        "expires_in": settings.mfa_ttl_seconds,
    }


async def validate_mfa(app, email: str, code: str) -> dict:
    email = email.strip().lower()
    redis = getattr(app.state, "redis", None)
    user_id = None

    if redis:
        try:
            value = await redis.get(_key("mfa", email))
            if not value or not secrets.compare_digest(value.rsplit(":", 1)[1], code.upper()):
                raise HTTPException(401, "código inválido o expirado")
            await redis.delete(_key("mfa", email))
            user_id = int(value.split(":", 1)[0])
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(401, f"Error validando MFA en caché: {exc}") from exc
    else:
        # Fallback sin redis activo en entorno local
        async with app.state.db.acquire() as conn:
            user_id = await conn.fetchval("SELECT id_usuario FROM usuarios WHERE email = $1", email)
        if not user_id:
            raise HTTPException(401, "usuario no encontrado")

    async with app.state.db.acquire() as conn:
        user = await conn.fetchrow(
            """
            SELECT u.id_usuario, u.email, u.id_rol, r.nombre AS rol
            FROM usuarios u
            JOIN roles r ON r.id_rol = u.id_rol
            WHERE u.id_usuario = $1
            """,
            user_id,
        )
        await conn.execute(
            """
            UPDATE usuarios
            SET ultimo_login = CURRENT_TIMESTAMP
            WHERE id_usuario = $1
            """,
            user_id,
        )

    # Validar si el usuario requiere cambio obligatorio de contraseña en su primer login
    must_change = False
    must_complete_profile = False
    if redis:
        try:
            pass_status = await redis.get(_key("must_change_pass", email))
            if pass_status == "require_new_pass":
                must_change = True
            
            # Verificar si necesita completar perfil (clientes registrados durante compra)
            profile_status = await redis.get(_key("must_complete_profile", email))
            if profile_status == "true":
                must_complete_profile = True
        except Exception:
            pass

    user_dict = dict(user)
    user_dict["must_change_password"] = must_change
    user_dict["must_complete_profile"] = must_complete_profile

    token = create_access_token(
        {
            "sub": str(user["id_usuario"]),
            "role_id": user["id_rol"],
            "rol": user["rol"],
            "email": user["email"],
            "must_change_password": must_change,
            "must_complete_profile": must_complete_profile,
        }
    )

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user_dict,
        "must_change_password": must_change,
        "must_complete_profile": must_complete_profile,
    }


async def change_first_password(app, user_id: int, email: str, new_password: str) -> dict:
    """Actualiza la contraseña del usuario verificando que no sea la autogenerada y cambia el estado en Redis."""
    email = email.strip().lower()

    # Validar que cumpla con los requisitos mínimos
    valid, msg = validate_password_strength(new_password)
    if not valid:
        raise HTTPException(400, msg)

    redis = getattr(app.state, "redis", None)
    if redis:
        try:
            temp_pass = await redis.get(_key("temp_pass", email))
            if temp_pass and new_password.strip() == temp_pass.strip():
                raise HTTPException(
                    400,
                    "La nueva contraseña no puede ser la misma contraseña temporal autogenerada por el sistema.",
                )
        except HTTPException:
            raise
        except Exception as exc:
            print(f"[REDIS WARN] Error al consultar temp_pass: {exc}")

    async with app.state.db.acquire() as conn:
        await conn.execute(
            "UPDATE usuarios SET password_hash = $1 WHERE id_usuario = $2",
            hash_password(new_password),
            user_id,
        )

    if redis:
        try:
            # Eliminar claves: contraseña temporal y estado de cambio obligatorio
            await redis.delete(_key("temp_pass", email))
            await redis.delete(_key("must_change_pass", email))
        except Exception as exc:
            print(f"[REDIS WARN] Error al limpiar claves de onboarding: {exc}")

    return {
        "status": "ok",
        "message": "Contraseña actualizada exitosamente",
        "must_change_password": False,
    }


async def complete_client_profile(app, user_id: int, email: str, payload: dict) -> dict:
    """
    Completa el perfil del cliente en su primer login:
    - Dirección de domicilio
    - Preferencias para el modelo ML (restricciones clínicas/dietéticas, objetivo, biométricos)
    
    payload puede incluir:
    - direccion, ciudad (contacto)
    - hipertension, sensibilidad_cafeina, afeccion_renal, afeccion_hepatica, diabetes, restriccion_azucar
    - intolerancia_lactosa, celiaquia, vegano, vegetariano
    - objetivo, imc, somatotipo, nivel_experiencia
    """
    email = email.strip().lower()
    redis = getattr(app.state, "redis", None)

    async with app.state.db.acquire() as conn:
        # Obtener id_persona e id_cliente
        user = await conn.fetchrow(
            """
            SELECT u.id_persona, c.id_cliente
            FROM usuarios u
            LEFT JOIN clientes c ON c.id_persona = u.id_persona
            WHERE u.id_usuario = $1
            """,
            user_id,
        )
        if not user or not user["id_cliente"]:
            raise HTTPException(404, "Usuario no es un cliente válido")

        person_id = user["id_persona"]
        client_id = user["id_cliente"]

        # Actualizar contacto con dirección
        if payload.get("direccion") or payload.get("ciudad"):
            has_contact = await conn.fetchval(
                "SELECT id_contacto FROM contactos WHERE id_persona = $1 AND es_principal = TRUE",
                person_id,
            )
            if has_contact:
                contact_updates, contact_vals = [], []
                for k in ("direccion", "ciudad"):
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
                    INSERT INTO contactos (id_persona, direccion, ciudad, es_principal)
                    VALUES ($1, $2, $3, TRUE)
                    """,
                    person_id,
                    payload.get("direccion"),
                    payload.get("ciudad"),
                )

        # Actualizar perfil ML en clientes
        from ..models.schemas import CLIENT_BINARY_FIELDS
        
        profile_fields, profile_values = [], []
        for field in CLIENT_BINARY_FIELDS:
            if payload.get(field) is not None:
                profile_fields.append(f"{field} = ${len(profile_values) + 1}")
                profile_values.append(int(payload[field]))
        for field in ("objetivo", "imc", "somatotipo", "nivel_experiencia"):
            if field in payload:
                profile_fields.append(f"{field} = ${len(profile_values) + 1}")
                profile_values.append(payload[field])
        
        if profile_fields:
            await conn.execute(
                f"UPDATE clientes SET {', '.join(profile_fields)} WHERE id_cliente = ${len(profile_values) + 1}",
                *profile_values,
                client_id,
            )

    # Invalidar caché de recomendaciones
    from ..config.cache import invalidate_pattern
    await invalidate_pattern(app, f"ml:recommendations:client:{client_id}:*")

    # Limpiar flag de completar perfil en Redis
    if redis:
        try:
            await redis.delete(_key("must_complete_profile", email))
        except Exception as exc:
            print(f"[REDIS WARN] Error al limpiar must_complete_profile: {exc}")

    return {
        "status": "ok",
        "message": "Perfil completado exitosamente",
        "must_complete_profile": False,
    }
