"""Túnel WebSocket de notificaciones en vivo.

El navegador no puede adjuntar cabeceras `Authorization` al abrir un WebSocket,
así que el token JWT viaja como parámetro de consulta (`?token=...`) y se valida
con la misma función que el resto de la API.
"""
from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from ..config.security import decode_access_token

router = APIRouter(tags=["ws"])


@router.websocket("/ws/notifications")
async def notifications_socket(websocket: WebSocket, token: str = Query("")):
    try:
        user = decode_access_token(token)
    except ValueError:
        # 1008 = policy violation (token ausente, inválido o expirado).
        await websocket.close(code=1008)
        return

    hub = getattr(websocket.app.state, "events", None)
    if hub is None:
        await websocket.close(code=1011)
        return

    await websocket.accept()
    await hub.connect(websocket, user)
    try:
        while True:
            # El cliente sólo mantiene el canal abierto (pings); no procesamos datos.
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        await hub.disconnect(websocket)
