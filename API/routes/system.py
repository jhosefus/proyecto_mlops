import asyncio

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from datetime import date
import mimetypes

from ..config.security import decode_access_token
from ..config.storage import get_stored_file, upload_file, upload_image
from ..controllers import auth, categories, clients, inventory, products, profile, reservas as reservas_controller, sales, users, employees, notifications
from ..controllers.dashboard import get_dashboard, get_dashboard_charts
from ..models.schemas import (
    CategoriaIn,
    ChangeFirstPasswordPayload,
    ChangePasswordPayload,
    ClientCreatePayload,
    ClientUpdatePayload,
    LoginPayload,
    LoteIn,
    MFAValidatePayload,
    ProductoIn,
    ProductoUpdatePayload,
    ProfileUpdatePayload,
    RegisterPayload,
    SalePayload,
    SaleUpdatePayload,
    UserUpdatePayload,
)

router = APIRouter(prefix="/system", tags=["system"])
bearer = HTTPBearer()


async def current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer)):
    try:
        return decode_access_token(credentials.credentials)
    except ValueError as exc:
        raise HTTPException(401, str(exc)) from exc


def allow(*roles):
    async def dependency(user=Depends(current_user)):
        if user["role_id"] not in roles:
            raise HTTPException(403, "rol sin permisos para esta operación")
        return user

    return dependency

@router.post("/auth/register")
async def register(payload: RegisterPayload, request: Request):
    # Self-registration never grants a privileged role.
    if payload.id_rol != 4:
        raise HTTPException(403, "los roles internos deben ser creados por un administrador")
    return await auth.register_user(request.app, payload.dict())


@router.get("/auth/setup-status")
async def setup_status(request: Request):
    return await users.users_exist(request.app)


@router.post("/auth/bootstrap-admin")
async def bootstrap_admin(payload: RegisterPayload, request: Request):
    return await users.bootstrap_admin(request.app, payload.dict())


@router.post("/auth/login")
async def login(payload: LoginPayload, request: Request):
    return await auth.login_user(request.app, str(payload.email), payload.password)


@router.post("/auth/mfa/validate")
async def validate_mfa(payload: MFAValidatePayload, request: Request):
    return await auth.validate_mfa(request.app, str(payload.email), payload.code)


@router.post("/auth/change-first-password")
async def change_first_password(
    payload: ChangeFirstPasswordPayload,
    request: Request,
    user=Depends(current_user),
):
    return await auth.change_first_password(
        request.app,
        int(user["sub"]),
        user.get("email") or "",
        payload.new_password,
    )


@router.post("/auth/complete-profile")
async def complete_client_profile(
    request: Request,
    user=Depends(current_user),
):
    """Completar perfil del cliente en primer login (dirección + preferencias ML)."""
    # Solo para clientes (rol 4)
    if user.get("role_id") != 4:
        raise HTTPException(403, "Solo clientes pueden completar su perfil")
    
    # Obtener el payload del body
    import json
    body = await request.body()
    payload = json.loads(body) if body else {}
    
    return await auth.complete_client_profile(
        request.app,
        int(user["sub"]),
        user.get("email") or "",
        payload,
    )


# --- Perfil propio del usuario (disponible para TODOS los roles) ---
@router.get("/me", summary="Ver mi perfil")
async def get_my_profile(request: Request, user=Depends(current_user)):
    return await profile.get_my_profile(request.app, int(user["sub"]))


@router.patch("/me", summary="Editar mi perfil")
async def update_my_profile(
    payload: ProfileUpdatePayload,
    request: Request,
    user=Depends(current_user),
):
    return await profile.update_my_profile(request.app, int(user["sub"]), payload.dict(exclude_unset=True))


@router.post("/me/password", summary="Cambiar mi contraseña")
async def change_my_password(
    payload: ChangePasswordPayload,
    request: Request,
    user=Depends(current_user),
):
    return await profile.change_my_password(
        request.app,
        int(user["sub"]),
        payload.current_password,
        payload.new_password,
    )


@router.post("/me/profile-photo", summary="Subir mi foto de perfil")
async def upload_my_profile_photo(
    request: Request,
    file: UploadFile = File(...),
    user=Depends(current_user),
):
    return await profile.upload_my_profile_photo(request.app, int(user["sub"]), file)


@router.post("/users")
async def create_internal_user(
    payload: RegisterPayload,
    request: Request,
    _=Depends(allow(1)),
):
    return await auth.register_user(request.app, payload.dict())


@router.get("/users")
async def list_users(request: Request, include_inactive: bool = False, _=Depends(allow(1))):
    return await users.list_users(request.app, include_inactive)


@router.patch("/users/{user_id}")
async def update_user(user_id: int, payload: UserUpdatePayload, request: Request, actor=Depends(allow(1))):
    return await users.update_user(request.app, user_id, payload.dict(exclude_unset=True), int(actor["sub"]))


@router.delete("/users/{user_id}")
async def deactivate_user(user_id: int, request: Request, actor=Depends(allow(1))):
    return await users.deactivate_user(request.app, user_id, int(actor["sub"]))


# --- Empleados ---
@router.get("/employees")
async def list_employees(request: Request, _=Depends(allow(1))):
    return await employees.list_employees(request.app)


@router.post("/employees")
async def create_employee(
    request: Request,
    payload: RegisterPayload,
    _=Depends(allow(1)),
):
    """Crear empleado (admin). Requiere id_rol en {1,2,3}."""
    if payload.id_rol not in (1, 2, 3):
        raise HTTPException(400, "El rol debe ser 1 (admin), 2 (cajas) o 3 (inventario)")
    return await auth.register_user(request.app, payload.dict())


@router.post("/employees/with-document")
async def create_employee_with_document(
    request: Request,
    nombre: str,
    apellido: str,
    email: str,
    id_rol: int,
    cargo: str = "staff",
    salario: float = 0,
    telefono: str = "",
    tipo_documento: str = "CI",
    numero_documento: str = "",
    complemento: str = "",
    file: UploadFile = File(...),
    _=Depends(allow(1)),
):
    """
    Crear empleado y subir su documento de identidad (foto/escaneo).
    La imagen se convierte a WebP automáticamente.
    """
    if id_rol not in (1, 2, 3):
        raise HTTPException(400, "El rol debe ser 1 (admin), 2 (cajas) o 3 (inventario)")

    # Primero crear el usuario
    payload = {
        "nombre": nombre,
        "apellido": apellido,
        "email": email,
        "id_rol": id_rol,
        "cargo": cargo,
        "salario": salario,
        "telefono": telefono,
    }
    user_result = await auth.register_user(request.app, payload)

    # Luego crear el empleado y subir documento
    employee_payload = {
        "id_usuario": user_result["id_usuario"],
        "nombre": nombre,
        "apellido": apellido,
        "cargo": cargo,
        "salario": salario,
    }

    employee = await employees.create_employee_with_doc(
        request.app,
        employee_payload,
        doc_file=file,
        doc_type=tipo_documento,
        doc_number=numero_documento,
        doc_complement=complemento,
    )

    return {
        "usuario": user_result,
        "empleado": employee,
    }


@router.post("/employees/{employee_id}/document")
async def upload_employee_document(
    employee_id: int,
    request: Request,
    tipo_documento: str = "CI",
    numero_documento: str = "",
    complemento: str = "",
    file: UploadFile = File(...),
    _=Depends(allow(1)),
):
    """Subir documento de identidad para un empleado existente."""
    result = await employees.upload_employee_document(
        request.app,
        employee_id,
        file,
        doc_type=tipo_documento,
        doc_number=numero_documento,
        doc_complement=complemento,
    )
    return result


@router.get("/employees/{employee_id}/document")
async def get_employee_document(employee_id: int, request: Request, _=Depends(allow(1))):
    """Obtener información del documento de un empleado."""
    doc = await employees.get_employee_document(request.app, employee_id)
    if not doc:
        raise HTTPException(404, "No hay documento registrado para este empleado")
    return doc


# --- Foto de Perfil de Empleados ---
@router.post("/employees/{employee_id}/profile-photo")
async def upload_employee_profile_photo(
    employee_id: int,
    request: Request,
    file: UploadFile = File(...),
    _=Depends(allow(1)),
):
    """Subir foto de perfil para un empleado. Se convierte a WebP automáticamente."""
    result = await employees.upload_employee_profile_photo(request.app, employee_id, file)
    return result


@router.get("/employees/{employee_id}/profile-photo")
async def get_employee_profile_photo(employee_id: int, request: Request, _=Depends(allow(1))):
    """Obtener URL de la foto de perfil de un empleado."""
    photo_url = await employees.get_employee_profile_photo(request.app, employee_id)
    if not photo_url:
        raise HTTPException(404, "No hay foto de perfil para este empleado")
    return {"url": photo_url}


# --- Notificaciones y Alertas ---
@router.get("/notifications")
async def get_notifications(request: Request, user=Depends(allow(1, 2, 3, 4))):
    """Obtener notificaciones para el usuario actual. Los clientes reciben el
    estado vigente de sus reservas; el personal, alertas de stock y reservas
    pendientes. Lo mismo que empuja el WebSocket, para poder reconciliar al cargar."""
    async with request.app.state.db.acquire() as conn:
        user_id = await conn.fetchval(
            "SELECT id_usuario FROM usuarios WHERE id_usuario = $1",
            int(user["sub"]),
        )
    items = await notifications.get_notifications_for_user(
        request.app, user_id, user["role_id"]
    )
    return {"notifications": items}


@router.get("/alerts/low-stock")
async def get_low_stock_alerts(request: Request, _=Depends(allow(1, 3))):
    """Obtener alertas de bajo stock y próximos vencimientos."""
    alerts = await notifications.check_low_stock_alerts(request.app)
    return {"alerts": alerts}


@router.get("/alerts/product/{product_id}")
async def get_product_stock_detail(product_id: int, request: Request, _=Depends(allow(1, 2, 3))):
    """Obtener detalle de stock vendible de un producto (por lotes)."""
    detail = await notifications.check_product_stock(request.app, product_id)
    return detail


@router.get("/clients")
async def list_clients(
    request: Request,
    include_inactive: bool = False,
    query: str = "",
    _=Depends(allow(1, 2)),
):
    return await clients.list_clients(request.app, include_inactive=include_inactive, query=query)


@router.get("/clients/{client_id}")
async def get_client(
    client_id: int,
    request: Request,
    _=Depends(allow(1, 2)),
):
    return await clients.get_client(request.app, client_id)


@router.post("/clients")
async def create_client(
    payload: ClientCreatePayload,
    request: Request,
    _=Depends(allow(1, 2)),
):
    return await clients.create_client(request.app, payload.dict())


@router.patch("/clients/{client_id}")
async def update_client(
    client_id: int,
    payload: ClientUpdatePayload,
    request: Request,
    _=Depends(allow(1, 2)),
):
    return await clients.update_client(request.app, client_id, payload.dict(exclude_unset=True))


@router.delete("/clients/{client_id}")
async def deactivate_client(
    client_id: int,
    request: Request,
    _=Depends(allow(1, 2)),
):
    return await clients.deactivate_client(request.app, client_id)


@router.post("/clients/{client_id}/profile-photo", summary="Subir foto de perfil de un cliente")
async def upload_client_profile_photo(
    client_id: int,
    request: Request,
    file: UploadFile = File(...),
    _=Depends(allow(1, 2)),
):
    return await clients.upload_client_profile_photo(request.app, client_id, file)


@router.get("/categories")
async def list_categories(
    request: Request,
    _=Depends(allow(1, 2, 3, 4)),
):
    return await categories.list_categories(request.app)


@router.post("/categories")
async def create_category(
    payload: CategoriaIn,
    request: Request,
    _=Depends(allow(1, 2, 3)),
):
    return await categories.create_category(request.app, payload.dict())


@router.get("/products")
async def list_products(
    request: Request,
    _=Depends(allow(1, 2, 3, 4)),
):
    return await products.list_products(request.app)


@router.get("/products/{product_id}")
async def get_product(
    product_id: int,
    request: Request,
    _=Depends(allow(1, 2, 3, 4)),
):
    product = await products.get_product(request.app, product_id)
    if not product:
        raise HTTPException(404, "producto no encontrado")
    return product


@router.post("/products")
async def create_product(
    payload: ProductoIn,
    request: Request,
    _=Depends(allow(1, 2, 3)),
):
    return await products.create_product(request.app, payload.dict())


@router.patch("/products/{product_id}")
async def update_product(
    product_id: int,
    payload: ProductoUpdatePayload,
    request: Request,
    _=Depends(allow(1, 2, 3)),
):
    updated = await products.update_product(request.app, product_id, payload.dict(exclude_unset=True))
    if not updated:
        raise HTTPException(404, "producto no encontrado")
    return updated


@router.delete("/products/{product_id}")
async def delete_product(
    product_id: int,
    request: Request,
    _=Depends(allow(1, 2, 3)),
):
    success = await products.delete_product(request.app, product_id)
    if not success:
        raise HTTPException(404, "producto no encontrado")
    return {"status": "ok", "message": "producto eliminado"}


@router.post("/inventory/lots")
async def create_lot(
    payload: LoteIn,
    request: Request,
    user=Depends(allow(1, 3)),
):
    async with request.app.state.db.acquire() as conn:
        employee_id = await conn.fetchval(
            """
            SELECT id_empleado
            FROM empleados e
            JOIN usuarios u USING (id_persona)
            WHERE u.id_usuario = $1
            """,
            int(user["sub"]),
        )
    return await inventory.create_lot(request.app, payload.dict(), employee_id)


@router.get("/inventory/lots-available")
async def list_available_lots(request: Request, _=Depends(allow(1, 2))):
    from ..config.db import fetch_all
    rows = await fetch_all(
        request.app,
        """SELECT l.id_lote, l.id_producto, p.nombre AS producto_nombre,
                  l.cantidad_actual, l.fecha_vencimiento, p.precio_venta_base
           FROM lotes l JOIN productos p USING (id_producto)
           WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE
           ORDER BY l.fecha_vencimiento, p.nombre""",
    )
    return [
        {**dict(row), "precio_venta_base": float(row["precio_venta_base"])}
        for row in rows
    ]


@router.get("/sales")
async def list_sales(
    request: Request,
    _=Depends(allow(1)),
):
    return await sales.list_sales(request.app, limit=500)


@router.get("/sales/validate/{codigo}", summary="Validar un comprobante de venta")
async def validate_receipt(
    codigo: str,
    request: Request,
    _=Depends(allow(1, 2)),
):
    """Comprueba que un código de comprobante existe y devuelve la venta asociada."""
    return await sales.validate_receipt(request.app, codigo)


@router.post("/sales/with-client-registration")
async def create_sale_with_client_registration(
    request: Request,
    user=Depends(allow(1, 2)),
):
    """
    Registrar una venta y crear cliente nuevo en el mismo proceso.
    
    Permite al vendedor registrar un cliente con datos mínimos (nombre, apellido, email/teléfono)
    durante la venta. El cliente recibe contraseña temporal por email y gana puntos de fidelidad.
    
    Body esperado:
    {
        "items": [...],  // igual que SalePayload.items
        "metodo_pago": "...",
        "cliente_nuevo": {
            "nombre": "...",
            "apellido": "...",
            "email": "...",  // opcional si hay telefono
            "telefono": "...",  // opcional si hay email
            "direccion": "...",  // opcional
            "ciudad": "..."  // opcional
        }
    }
    """
    import json
    body = await request.body()
    data = json.loads(body)
    
    sale_data = {
        "items": data.get("items", []),
        "metodo_pago": data.get("metodo_pago"),
    }
    
    cliente_nuevo = data.get("cliente_nuevo")
    if not cliente_nuevo:
        raise HTTPException(400, "Se requieren datos del cliente nuevo")
    
    if not cliente_nuevo.get("nombre") or not cliente_nuevo.get("apellido"):
        raise HTTPException(400, "Nombre y apellido son requeridos")
    
    if not cliente_nuevo.get("email") and not cliente_nuevo.get("telefono"):
        raise HTTPException(400, "Se requiere al menos email o teléfono")

    async with request.app.state.db.acquire() as conn:
        employee_id = await conn.fetchval(
            "SELECT id_empleado FROM empleados WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1)",
            int(user["sub"]),
        )
    if employee_id is None and user["role_id"] == 2:
        raise HTTPException(403, "el usuario no tiene un perfil de empleado asociado")

    # 1. Registrar cliente nuevo
    client_result = await auth.register_client_during_purchase(request.app, {
        "nombre": cliente_nuevo["nombre"],
        "apellido": cliente_nuevo["apellido"],
        "email": cliente_nuevo.get("email"),
        "telefono": cliente_nuevo.get("telefono"),
        "direccion": cliente_nuevo.get("direccion"),
        "ciudad": cliente_nuevo.get("ciudad"),
    })
    
    client_id = client_result["id_cliente"]
    sale_data["id_cliente"] = client_id
    sale_data["id_empleado"] = employee_id

    # 2. Crear la venta
    result = await sales.create_sale(request.app, sale_data)
    
    return {
        "venta": result,
        "cliente": {
            "id_cliente": client_id,
            "nombre": client_result["nombre"],
            "apellido": client_result["apellido"],
            "email": client_result["email"],
            "puntos_fidelidad": client_result["puntos_fidelidad"],
            "temp_password": client_result.get("temp_password"),
            "must_change_password": client_result.get("must_change_password"),
            "must_complete_profile": client_result.get("must_complete_profile"),
        },
        "mensaje": "Venta registrada y cliente creado. Contraseña temporal enviada por email."
    }


@router.post("/sales/direct")
async def create_direct_sale(
    request: Request,
    user=Depends(allow(1, 2)),
):
    """
    Venta directa SIN crear cuenta de cliente.
    - Permite registrar la venta solo con el nombre para el comprobante
    - Si se envía email, manda la factura virtual
    - NO genera puntos de fidelidad
    - NO crea usuario en el sistema

    Body esperado:
    {
        "items": [...],
        "metodo_pago": "...",
        "email_factura": "cliente@email.com",  // opcional
        "nombre_cliente": "Nombre Apellido"  // opcional, para el comprobante
    }
    """
    import json
    body = await request.body()
    data = json.loads(body)

    sale_data = {
        "items": data.get("items", []),
        "metodo_pago": data.get("metodo_pago"),
        "id_cliente": None,  # Sin cliente = sin puntos
        "monto_recibido": data.get("monto_recibido"),
        "cambio": data.get("cambio"),
    }

    email_factura = (data.get("email_factura") or "").strip()
    nombre_cliente = (data.get("nombre_cliente") or "").strip() or "Cliente casual"

    async with request.app.state.db.acquire() as conn:
        employee_id = await conn.fetchval(
            "SELECT id_empleado FROM empleados WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1)",
            int(user["sub"]),
        )
    if employee_id is None and user["role_id"] == 2:
        raise HTTPException(403, "el usuario no tiene un perfil de empleado asociado")

    sale_data["id_empleado"] = employee_id
    result = await sales.create_sale(request.app, sale_data)

    # Enviar factura virtual por email (sin puntos) solo si se proporcionó correo.
    if email_factura:
        try:
            from ..config.email import send_purchase_confirmation_email
            from ..config.db import fetch_row
            
            # Obtener detalles de la venta para el email
            venta = await fetch_row(request.app, "SELECT * FROM ventas WHERE id_venta = $1", result["id_venta"])
            
            await send_purchase_confirmation_email(
                request.app,
                email_factura,
                {
                    "titulo": "Factura de compra - BolFitness",
                    "fecha_compra": venta["fecha_venta"].isoformat() if venta.get("fecha_venta") else "",
                    "productos": [
                        {
                            "nombre": item.get("nombre", "Producto"),
                            "precio": float(item.get("precio_unitario", 0)),
                            "cantidad": item.get("cantidad", 1),
                            "subtotal": float(item.get("cantidad", 1) * item.get("precio_unitario", 0)),
                        }
                        for item in data.get("items", [])
                    ],
                    "total": float(result["total"]),
                    "puntos_ganados": 0,
                    "codigo_compra": result.get("codigo_unico"),
                    "cliente_nombre": nombre_cliente,
                    "es_venta_directa": True,
                }
            )
        except Exception as e:
            print(f"[WARN] No se pudo enviar email de factura directa: {e}")
    
    return {
        "venta": result,
        "mensaje": "Venta directa registrada. Factura virtual enviada por email. No se generaron puntos de fidelidad.",
        "puntos_ganados": 0,
    }


@router.post("/sales")
async def create_sale(
    payload: SalePayload,
    request: Request,
    user=Depends(allow(1, 2)),
):
    """Registrar una venta de productos.
    
    - Administrador o cajas pueden registrar ventas
    - Si la venta incluye reservas, no se otorgan puntos
    - Se genera código único de compra
    - Se envía correo de confirmación al cliente
    """
    sale_data = payload.dict()
    async with request.app.state.db.acquire() as conn:
        employee_id = await conn.fetchval(
            "SELECT id_empleado FROM empleados WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1)",
            int(user["sub"]),
        )
    if employee_id is None and user["role_id"] == 2:
        raise HTTPException(403, "el usuario no tiene un perfil de empleado asociado")
    sale_data["id_empleado"] = employee_id
    result = await sales.create_sale(request.app, sale_data)
    # El invalidate_pattern ya está dentro de create_sale
    return result


@router.put("/sales/{venta_id}", summary="Editar una venta existente")
async def update_sale(
    venta_id: int,
    payload: SaleUpdatePayload,
    request: Request,
    _=Depends(allow(1)),
):
    """Editar una venta (solo administrador).

    Permite corregir el cliente, el método de pago, los productos/cantidades y el
    canje de puntos. El backend revierte el stock y los puntos anteriores y los
    vuelve a aplicar dentro de una única transacción.
    """
    return await sales.update_sale(request.app, venta_id, payload.dict())


@router.post("/sales/reservation", summary="Crear reserva de producto")
async def create_reservation_endpoint(
    request: Request,
    product_id: int,
    quantity: int = 1,
    user=Depends(allow(4)),
):
    client_id = await request.app.state.db.fetchval(
        "SELECT id_cliente FROM clientes WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1)",
        int(user["sub"]),
    )
    if client_id is None:
        raise HTTPException(404, "el usuario no tiene un perfil de cliente asociado")
    reservation = await reservas_controller.create_reservation(request.app, int(client_id), product_id, quantity)
    return {"mensaje": "Solicitud de reserva enviada al vendedor.", "reserva": reservation}


@router.post("/sales/confirm-reservation", summary="Aprobar solicitud de reserva")
async def confirm_reservation_endpoint(
    request: Request,
    codigo_reserva: str,
    user=Depends(allow(1, 2)),
):
    employee_id = await request.app.state.db.fetchval(
        "SELECT id_empleado FROM empleados WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1)",
        int(user["sub"]),
    )
    return await reservas_controller.approve_reservation(request.app, codigo_reserva, employee_id)


@router.get("/cliente/compras", summary="Listar compras del cliente")
async def cliente_compras(
    request: Request,
    user=Depends(allow(4)),
):
    from ..config.db import fetch_all
    rows = await fetch_all(
        request.app,
        """SELECT v.id_venta, v.fecha_venta, v.total, v.metodo_pago, v.puntos_ganados,
                  v.subtotal, v.descuento_porcentaje, v.descuento_monto, v.puntos_canjeados,
                  v.codigo_unico,
                  COALESCE(json_agg(json_build_object(
                      'nombre', p.nombre, 'cantidad', d.cantidad,
                      'precio_unitario', d.precio_unitario, 'subtotal', d.subtotal
                  ) ORDER BY d.id_detalle) FILTER (WHERE d.id_detalle IS NOT NULL), '[]'::json) AS items
           FROM ventas v
           LEFT JOIN detalle_ventas d USING (id_venta)
           LEFT JOIN lotes l USING (id_lote)
           LEFT JOIN productos p USING (id_producto)
           WHERE v.id_cliente = (SELECT id_cliente FROM clientes
               WHERE id_persona = (SELECT id_persona FROM usuarios WHERE id_usuario = $1))
           GROUP BY v.id_venta ORDER BY v.fecha_venta DESC""",
        int(user["sub"]),
    )
    import json
    result = []
    for row in rows:
        items = row["items"]
        if isinstance(items, str):
            items = json.loads(items)
        result.append({
            **dict(row),
            "total": float(row["total"]),
            "subtotal": float(row["subtotal"] or 0),
            "descuento_monto": float(row["descuento_monto"] or 0),
            "items": [
                {**item, "precio_unitario": float(item["precio_unitario"]), "subtotal": float(item["subtotal"])}
                for item in items
            ],
        })
    return result


@router.get("/cliente/puntos", summary="Estado de fidelidad del cliente")
async def cliente_puntos(
    request: Request,
    user=Depends(allow(4)),
):
    """Saldo de puntos del cliente y tramos de descuento disponibles."""
    from ..controllers import loyalty

    saldo = await request.app.state.db.fetchval(
        """SELECT c.puntos_fidelidad FROM clientes c
           JOIN usuarios u USING (id_persona)
           WHERE u.id_usuario = $1""",
        int(user["sub"]),
    )
    if saldo is None:
        raise HTTPException(404, "el usuario no tiene un perfil de cliente asociado")
    return loyalty.resumen_puntos(int(saldo))


@router.get("/empleado/ventas", summary="Ver ventas del empleado")
async def empleado_ventas(
    request: Request,
    user=Depends(allow(1, 2)),
):
    return await sales.list_employee_sales(request.app, int(user["sub"]))

@router.get("/empleado/reservas-pendientes", summary="Ver reservas pendientes")
async def empleado_reservas_pendientes(
    request: Request,
    user=Depends(allow(1, 2)),
):
    await reservas_controller.cancel_expired_reservations(request.app)
    return await reservas_controller.list_reservations(request.app, pending_only=True)

@router.get("/cliente/reservas", summary="Ver mis reservas")
async def cliente_reservas(
    request: Request,
    user=Depends(allow(4)),
):
    client_id = await request.app.state.db.fetchval(
        """SELECT c.id_cliente FROM clientes c JOIN usuarios u USING (id_persona) WHERE u.id_usuario = $1""",
        int(user["sub"]),
    )
    if not client_id:
        raise HTTPException(404, "el usuario no tiene un perfil de cliente asociado")
    return await reservas_controller.list_client_reservations(request.app, int(client_id))

@router.get("/admin/ventas-generales", summary="Ver todas las ventas (admin)")
async def admin_ventas_generales(
    request: Request,
    user=Depends(allow(1)),
):
    return await sales.list_sales(request.app, limit=500)

@router.get("/admin/reservas-totales", summary="Ver todas las reservas (admin)")
async def admin_reservas_totales(
    request: Request,
    user=Depends(allow(1)),
):
    await reservas_controller.cancel_expired_reservations(request.app)
    return await reservas_controller.list_reservations(request.app)
@router.get("/dashboard")
async def dashboard(
    request: Request,
    user=Depends(allow(1, 2, 3)),  # Admin, Cajas, Inventario
):
    return await get_dashboard(request.app)


@router.get("/dashboard/charts")
async def dashboard_charts(
    request: Request,
    user=Depends(allow(1, 2, 3)),
):
    return await get_dashboard_charts(request.app)


@router.get("/admin/reportes/periodos", summary="Meses con ventas disponibles para reportes")
async def admin_report_periods(request: Request, user=Depends(allow(1))):
    from ..config.db import fetch_all

    rows = await fetch_all(
        request.app,
        """SELECT DISTINCT date_trunc('month', fecha_venta)::date AS mes
             FROM ventas
            WHERE fecha_venta IS NOT NULL
            ORDER BY mes""",
    )
    months = [row["mes"].strftime("%Y-%m") for row in rows]
    return {"meses": months, "anios": sorted({int(value[:4]) for value in months})}


@router.get("/admin/reportes/mensuales", summary="Datos mensuales para exportar reportes")
async def admin_monthly_report(
    request: Request,
    desde: str,
    hasta: str,
    user=Depends(allow(1)),
):
    """Agrega ventas por mes para un reporte PDF seleccionado por el administrador."""
    def parse_month(value: str) -> date:
        try:
            year, month = (int(part) for part in value.split("-", 1))
            return date(year, month, 1)
        except (ValueError, TypeError):
            raise HTTPException(422, "Las fechas deben tener formato YYYY-MM.")

    start = parse_month(desde)
    end = parse_month(hasta)
    months = (end.year - start.year) * 12 + end.month - start.month
    if months < 0:
        raise HTTPException(422, "El mes inicial debe ser anterior o igual al mes final.")
    if months > 59:
        raise HTTPException(422, "El rango máximo del reporte es de 60 meses.")
    end_exclusive = date(end.year + 1, 1, 1) if end.month == 12 else date(end.year, end.month + 1, 1)

    from ..config.db import fetch_all
    meses, productos = await asyncio.gather(
        fetch_all(
            request.app,
            """SELECT date_trunc('month', fecha_venta)::date AS mes,
                      COUNT(*)::int AS ventas,
                      COALESCE(SUM(total), 0)::float8 AS ingresos,
                      COUNT(DISTINCT id_cliente)::int AS clientes
                 FROM ventas
                WHERE fecha_venta >= $1 AND fecha_venta < $2
                GROUP BY date_trunc('month', fecha_venta)::date
                ORDER BY mes""",
            start, end_exclusive,
        ),
        fetch_all(
            request.app,
            """SELECT p.nombre, SUM(d.cantidad)::int AS unidades,
                      COALESCE(SUM(d.subtotal), 0)::float8 AS ingresos
                 FROM ventas v
                 JOIN detalle_ventas d USING (id_venta)
                 JOIN lotes l USING (id_lote)
                 JOIN productos p USING (id_producto)
                WHERE v.fecha_venta >= $1 AND v.fecha_venta < $2
                GROUP BY p.id_producto, p.nombre
                ORDER BY unidades DESC, ingresos DESC
                LIMIT 10""",
            start, end_exclusive,
        ),
    )
    return {
        "desde": desde,
        "hasta": hasta,
        "meses": [dict(row) for row in meses],
        "productos_top": [dict(row) for row in productos],
    }


@router.post("/storage/images/{owner_type}")
async def store_image(
    owner_type: str,
    request: Request,
    name: str = "producto",
    role: str = "general",
    file: UploadFile = File(...),
    _=Depends(allow(1, 2, 3)),
):
    return {
        "object_name": await upload_image(request.app, file, owner_type, name, role)
    }


@router.post("/storage/files/{owner_type}")
async def store_file(
    owner_type: str,
    request: Request,
    name: str = "archivo",
    role: str = "general",
    file: UploadFile = File(...),
    _=Depends(allow(1)),
):
    return {
        "object_name": await upload_file(request.app, file, owner_type, name, role)
    }


@router.get("/storage/{object_name:path}")
async def get_storage_object(object_name: str, request: Request):
    """Permite obtener/renderizar archivos e imágenes desde MinIO."""
    response = get_stored_file(request.app, object_name)
    content_type, _ = mimetypes.guess_type(object_name)
    if not content_type:
        if object_name.endswith(".webp"):
            content_type = "image/webp"
        else:
            content_type = "application/octet-stream"
    return StreamingResponse(response.stream(32 * 1024), media_type=content_type)
