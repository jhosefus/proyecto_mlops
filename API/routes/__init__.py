"""Registro central de rutas y ciclo de vida de infraestructura."""
from contextlib import asynccontextmanager
from fastapi import FastAPI
from .recommendations import router as recommendations_router
from .system import router as system_router
from .ws import router as ws_router
from . import reservas as reservas_router

def register_routes(app: FastAPI) -> None:
    app.include_router(recommendations_router, prefix="/recommendations")
    app.include_router(system_router)
    # El router ya declara prefix="/reservas"; no duplicarlo aquí.
    app.include_router(reservas_router.router)
    # Notificaciones asíncronas por WebSocket (autenticadas por token en la query).
    app.include_router(ws_router)
    from ..config.cache import close_cache, connect_cache
    from ..config.db import close_db, connect_db
    from ..config.events import EventHub
    from ..config.storage import close_storage, connect_storage
    @asynccontextmanager
    async def lifespan(instance: FastAPI):
        await connect_db(instance); await connect_cache(instance); await connect_storage(instance)
        instance.state.events = EventHub()
        try:
            yield
        finally:
            await close_storage(instance); await close_cache(instance); await close_db(instance)
    app.router.lifespan_context = lifespan
