from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..controllers import reservas
from ..config.db import fetch_row
from ..models.schemas import ReservaCartPayload, ReservaRetiroPayload
from .system import allow

router = APIRouter(prefix="/reservas", tags=["reservas"])


async def _client_id(request: Request, user: dict) -> int:
    client_id = await request.app.state.db.fetchval(
        """SELECT c.id_cliente FROM clientes c
           JOIN usuarios u USING (id_persona) WHERE u.id_usuario = $1""",
        int(user["sub"]),
    )
    if client_id is None:
        raise HTTPException(404, "El usuario no tiene un perfil de cliente asociado.")
    return int(client_id)


async def _employee_id(request: Request, user: dict) -> int | None:
    return await request.app.state.db.fetchval(
        """SELECT e.id_empleado FROM empleados e
           JOIN usuarios u USING (id_persona) WHERE u.id_usuario = $1""",
        int(user["sub"]),
    )


@router.post("")
async def create_reservation(
    request: Request,
    product_id: int,
    quantity: int = Query(1, gt=0),
    user=Depends(allow(4)),
):
    client_id = await _client_id(request, user)
    result = await reservas.create_reservation(request.app, client_id, product_id, quantity)
    return {"mensaje": "Solicitud de reserva enviada al vendedor.", "reserva": result}


@router.post("/carrito", summary="Reservar un carrito completo con un solo código")
async def create_cart_reservation(
    request: Request,
    payload: ReservaCartPayload,
    user=Depends(allow(4)),
):
    client_id = await _client_id(request, user)
    result = await reservas.create_cart_reservation(
        request.app, client_id, [item.model_dump() for item in payload.items]
    )
    return {"mensaje": "Solicitud de reserva enviada. Un empleado debe aprobarla.", "reserva": result}


@router.get("/cliente/reservas")
async def my_reservations(request: Request, user=Depends(allow(4))):
    client_id = await _client_id(request, user)
    await reservas.cancel_expired_reservations(request.app)
    return await reservas.list_client_reservations(request.app, client_id)


@router.get("/empleado/reservas-pendientes")
async def pending_reservations(request: Request, user=Depends(allow(1, 2))):
    await reservas.cancel_expired_reservations(request.app)
    return await reservas.list_reservations(request.app, pending_only=True)


@router.get("/empleado/reservas")
async def employee_reservations(request: Request, user=Depends(allow(1, 2))):
    """Todas las reservas (pendientes, aprobadas e historial) para gestión en caja."""
    await reservas.cancel_expired_reservations(request.app)
    return await reservas.list_reservations(request.app)


@router.get("/admin/reservas-totales")
async def all_reservations(request: Request, user=Depends(allow(1))):
    await reservas.cancel_expired_reservations(request.app)
    return await reservas.list_reservations(request.app)


@router.post("/confirm")
async def approve_reservation(
    request: Request,
    codigo_reserva: str,
    user=Depends(allow(1, 2)),
):
    await reservas.cancel_expired_reservations(request.app)
    employee_id = await _employee_id(request, user)
    result = await reservas.approve_reservation(request.app, codigo_reserva, employee_id)
    return {"mensaje": "Reserva aprobada. El cliente tiene 24 horas para retirarla.", "reserva": result}


@router.post("/retirada")
async def pickup_reservation(
    request: Request,
    payload: ReservaRetiroPayload,
    user=Depends(allow(1, 2)),
):
    """Registra la retirada de una reserva como venta con su cobro.

    El empleado indica la forma de venta, el monto recibido y el cambio entregado;
    opcionalmente ajusta las cantidades entregadas.
    """
    await reservas.cancel_expired_reservations(request.app)
    employee_id = await _employee_id(request, user)
    result = await reservas.complete_reservation(
        request.app,
        payload.codigo_reserva,
        employee_id,
        metodo_pago=payload.metodo_pago,
        monto_recibido=payload.monto_recibido,
        cambio=payload.cambio,
        items=[item.model_dump() for item in payload.items] if payload.items is not None else None,
    )
    return {"mensaje": "Retirada registrada como venta.", "reserva": result}
