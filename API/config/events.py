"""Canal de eventos en vivo (WebSocket) para notificaciones asíncronas.

El hub vive en memoria del proceso: no necesita tablas ni Redis. Registra cada
conexión con el usuario que la abrió (id + rol) y permite empujar avisos a un
usuario concreto, a un conjunto de roles o al usuario dueño de un cliente. Si el
proceso se reinicia, los clientes reconectan solos (el frontend reintenta con
backoff exponencial).
"""
from __future__ import annotations

import asyncio
from typing import Any, Iterable

from fastapi import WebSocket

from .db import fetch_val


class EventHub:
    def __init__(self) -> None:
        self._connections: dict[WebSocket, dict[str, Any]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, user: dict) -> None:
        sub = user.get("sub")
        async with self._lock:
            self._connections[websocket] = {
                "id_usuario": int(sub) if sub is not None else None,
                "role_id": user.get("role_id"),
            }

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.pop(websocket, None)

    async def _safe_send(self, websocket: WebSocket, payload: dict) -> None:
        try:
            await websocket.send_json(payload)
        except Exception:
            # La conexión ya no es utilizable: se descarta sin propagar el error.
            await self.disconnect(websocket)

    async def send_to_users(self, user_ids: Iterable[int], payload: dict) -> int:
        targets = {int(uid) for uid in user_ids if uid is not None}
        if not targets:
            return 0
        async with self._lock:
            sockets = [
                ws for ws, meta in self._connections.items()
                if meta.get("id_usuario") in targets
            ]
        for ws in sockets:
            await self._safe_send(ws, payload)
        return len(sockets)

    async def send_to_roles(self, roles: Iterable[int], payload: dict) -> int:
        role_set = set(roles)
        async with self._lock:
            sockets = [
                ws for ws, meta in self._connections.items()
                if meta.get("role_id") in role_set
            ]
        for ws in sockets:
            await self._safe_send(ws, payload)
        return len(sockets)


def get_hub(app) -> EventHub | None:
    return getattr(app.state, "events", None)


def notification_event(notification: dict) -> dict:
    """Envoltura estándar de un aviso. `type` permite al cliente distinguir tipos."""
    return {"type": "notification", "notification": notification}


async def send_to_roles(app, roles: Iterable[int], notification: dict) -> int:
    hub = get_hub(app)
    if hub is None:
        return 0
    return await hub.send_to_roles(roles, notification_event(notification))


async def send_to_client(app, client_id: int, notification: dict) -> int:
    """Empuja un aviso al usuario dueño del perfil de cliente indicado."""
    hub = get_hub(app)
    if hub is None:
        return 0
    user_id = await fetch_val(
        app,
        """SELECT u.id_usuario FROM clientes c
           JOIN usuarios u USING (id_persona)
           WHERE c.id_cliente = $1""",
        client_id,
    )
    if user_id is None:
        return 0
    return await hub.send_to_users([int(user_id)], notification_event(notification))


async def send_to_user(app, user_id: int, notification: dict) -> int:
    hub = get_hub(app)
    if hub is None:
        return 0
    return await hub.send_to_users([int(user_id)], notification_event(notification))
