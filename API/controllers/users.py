from fastapi import HTTPException

from ..config.db import run_in_transaction
from ..config.security import hash_password
from .auth import ROLE_NAMES


async def users_exist(app) -> dict:
    async with app.state.db.acquire() as conn:
        return {"has_users": bool(await conn.fetchval("SELECT EXISTS(SELECT 1 FROM usuarios)"))}


async def list_users(app, include_inactive: bool = False) -> list[dict]:
    where = "" if include_inactive else "WHERE u.estado = TRUE"
    async with app.state.db.acquire() as conn:
        rows = await conn.fetch(f"""
            SELECT u.id_usuario, u.id_rol, u.email, u.estado, u.ultimo_login, u.creado_en,
                   p.nombre, p.apellido, c.telefono, e.cargo, e.salario
            FROM usuarios u
            JOIN personas p ON p.id_persona = u.id_persona
            LEFT JOIN LATERAL (
                SELECT telefono FROM contactos WHERE id_persona = p.id_persona
                ORDER BY es_principal DESC, id_contacto DESC LIMIT 1
            ) c ON TRUE
            LEFT JOIN empleados e ON e.id_persona = p.id_persona
            {where}
            ORDER BY u.creado_en DESC
        """)
    return [dict(row) for row in rows]


async def bootstrap_admin(app, payload: dict) -> dict:
    async def operation(conn):
        if await conn.fetchval("SELECT EXISTS(SELECT 1 FROM usuarios)"):
            raise HTTPException(409, "la instalación ya tiene usuarios; ingrese con una cuenta existente")
        from .auth import register_user_in_connection
        return await register_user_in_connection(conn, {**payload, "id_rol": 1})
    try:
        return await run_in_transaction(app, operation)
    except HTTPException:
        raise
    except Exception as exc:
        if getattr(exc, "sqlstate", "") == "23505":
            raise HTTPException(409, "correo o persona ya registrada") from exc
        # Keep database failures inside FastAPI's normal response flow so CORS
        # headers are still included for the browser client.
        raise HTTPException(400, f"no se pudo crear el administrador inicial: {exc}") from exc


async def update_user(app, target_id: int, payload: dict, actor_id: int) -> dict:
    async def operation(conn):
        target = await conn.fetchrow("SELECT id_usuario, id_persona, id_rol, estado FROM usuarios WHERE id_usuario = $1 FOR UPDATE", target_id)
        if not target:
            raise HTTPException(404, "usuario no encontrado")
        if not target["estado"]:
            raise HTTPException(409, "no se puede editar un usuario desactivado")
        new_role = payload.get("id_rol", target["id_rol"])
        if target["id_rol"] == 1 and new_role != 1:
            admins = await conn.fetchval("SELECT COUNT(*) FROM usuarios WHERE id_rol = 1 AND estado = TRUE")
            if admins < 2:
                raise HTTPException(409, "debe mantenerse al menos un administrador activo")
        fields, values = [], []
        if payload.get("nombre") is not None: fields.append("nombre = $1"); values.append(payload["nombre"])
        if payload.get("apellido") is not None: fields.append(f"apellido = ${len(values)+1}"); values.append(payload["apellido"])
        if fields: await conn.execute(f"UPDATE personas SET {', '.join(fields)} WHERE id_persona = ${len(values)+1}", *values, target["id_persona"])
        user_fields, user_values = [], []
        if payload.get("email") is not None: user_fields.append("email = $1"); user_values.append(str(payload["email"]).lower())
        if payload.get("password") is not None: user_fields.append(f"password_hash = ${len(user_values)+1}"); user_values.append(hash_password(payload["password"]))
        if payload.get("id_rol") is not None: user_fields.append(f"id_rol = ${len(user_values)+1}"); user_values.append(new_role)
        if user_fields:
            try: await conn.execute(f"UPDATE usuarios SET {', '.join(user_fields)} WHERE id_usuario = ${len(user_values)+1}", *user_values, target_id)
            except Exception as exc:
                if getattr(exc, "sqlstate", "") == "23505": raise HTTPException(409, "el correo ya está registrado") from exc
                raise
        if payload.get("telefono") is not None:
            await conn.execute("DELETE FROM contactos WHERE id_persona = $1 AND es_principal = TRUE", target["id_persona"])
            await conn.execute("INSERT INTO contactos(id_persona, telefono, es_principal) VALUES($1, $2, TRUE)", target["id_persona"], payload["telefono"])
        # Documento de identidad (upsert): permite guardar el CI sin subir un archivo nuevo.
        if payload.get("tipo_documento") and payload.get("numero_documento"):
            doc_id = await conn.fetchval(
                "SELECT id_documento FROM documentos_identidad WHERE id_persona = $1 ORDER BY id_documento DESC LIMIT 1",
                target["id_persona"],
            )
            try:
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
                        target["id_persona"],
                        payload["tipo_documento"],
                        payload["numero_documento"],
                        payload.get("complemento"),
                    )
            except Exception as exc:
                if getattr(exc, "sqlstate", "") == "23505":
                    raise HTTPException(409, "ese documento ya está registrado") from exc
                raise
        if target["id_rol"] != new_role:
            if target["id_rol"] == 4: await conn.execute("DELETE FROM clientes WHERE id_persona = $1", target["id_persona"])
            else: await conn.execute("DELETE FROM empleados WHERE id_persona = $1", target["id_persona"])
            if new_role == 4: await conn.execute("INSERT INTO clientes(id_persona) VALUES($1)", target["id_persona"])
            else: await conn.execute("INSERT INTO empleados(id_persona, cargo, salario) VALUES($1, $2, $3)", target["id_persona"], payload.get("cargo") or ROLE_NAMES[new_role], payload.get("salario") or 0)
        elif new_role != 4 and (payload.get("cargo") is not None or payload.get("salario") is not None):
            await conn.execute("UPDATE empleados SET cargo = COALESCE($1, cargo), salario = COALESCE($2, salario) WHERE id_persona = $3", payload.get("cargo"), payload.get("salario"), target["id_persona"])
        return await _get_user(conn, target_id)
    return await run_in_transaction(app, operation)


async def deactivate_user(app, target_id: int, actor_id: int) -> dict:
    if target_id == actor_id:
        raise HTTPException(403, "no puede desactivar su propia cuenta")
    async def operation(conn):
        target = await conn.fetchrow("SELECT id_rol, estado FROM usuarios WHERE id_usuario = $1 FOR UPDATE", target_id)
        if not target: raise HTTPException(404, "usuario no encontrado")
        if not target["estado"]: raise HTTPException(409, "el usuario ya está desactivado")
        if target["id_rol"] == 1:
            admins = await conn.fetchval("SELECT COUNT(*) FROM usuarios WHERE id_rol = 1 AND estado = TRUE")
            if admins < 2: raise HTTPException(409, "no se puede desactivar al único administrador activo")
        await conn.execute("UPDATE usuarios SET estado = FALSE WHERE id_usuario = $1", target_id)
        return {"id_usuario": target_id, "estado": False, "message": "usuario desactivado lógicamente"}
    return await run_in_transaction(app, operation)


async def _get_user(conn, user_id: int) -> dict:
    row = await conn.fetchrow("""SELECT u.id_usuario,u.id_rol,u.email,u.estado,u.ultimo_login,u.creado_en,p.nombre,p.apellido,
        (SELECT telefono FROM contactos WHERE id_persona=p.id_persona ORDER BY es_principal DESC,id_contacto DESC LIMIT 1) telefono,
        e.cargo,e.salario FROM usuarios u JOIN personas p ON p.id_persona=u.id_persona LEFT JOIN empleados e ON e.id_persona=p.id_persona WHERE u.id_usuario=$1""", user_id)
    return dict(row)
