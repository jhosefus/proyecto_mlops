from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from ..config.settings import settings
from ..controllers.modeloML import main as ml_controller
from ..models.schemas import KnowledgeItem, ProductOut
from .system import allow

router = APIRouter()


class DatasetRef(BaseModel):
    """Dataset a reentrenar, con la ruta relativa que devolvió la subida."""

    ruta: str = Field(min_length=1, max_length=400)


class RecommendationFeedback(BaseModel):
    id_producto: int = Field(gt=0)
    util: bool


def _exigir_dev() -> None:
    """Las rutas de introspección no existen fuera de desarrollo."""
    if not settings.is_dev:
        raise HTTPException(404, "no encontrado")


@router.get("/top", response_model=List[ProductOut])
async def top_products(
    request: Request,
    limit: int = 5,
    _=Depends(allow(1, 4)),
):
    return await ml_controller.top_products(request.app, limit)


@router.get("/for-client/{client_id}")
async def for_client(
    client_id: int,
    request: Request,
    user=Depends(allow(1, 4)),
):
    # Clients can request only their own profile; the administrator can inspect all.
    if user["role_id"] == 4:
        async with request.app.state.db.acquire() as conn:
            owns = await conn.fetchval(
                """
                SELECT 1
                FROM clientes c
                JOIN usuarios u USING (id_persona)
                WHERE c.id_cliente = $1 AND u.id_usuario = $2
                """,
                client_id,
                int(user["sub"]),
            )
        if not owns:
            raise HTTPException(403, "no puede consultar recomendaciones de otro cliente")

    return await ml_controller.recommendations_for_client(request.app, client_id)


@router.get("/for-me")
async def for_me(request: Request, user=Depends(allow(4))):
    """El portal del cliente conoce id_usuario, no id_cliente: aquí se resuelve."""
    client_id = await request.app.state.db.fetchval(
        """
        SELECT c.id_cliente
        FROM clientes c
        JOIN usuarios u USING (id_persona)
        WHERE u.id_usuario = $1
        """,
        int(user["sub"]),
    )
    if not client_id:
        raise HTTPException(404, "el usuario no tiene un perfil de cliente asociado")
    return await ml_controller.recommendations_for_client(request.app, client_id)


@router.post("/feedback")
async def recommendation_feedback(
    payload: RecommendationFeedback,
    request: Request,
    user=Depends(allow(4)),
):
    client_id = await request.app.state.db.fetchval(
        """
        SELECT c.id_cliente
        FROM clientes c
        JOIN usuarios u USING (id_persona)
        WHERE u.id_usuario = $1
        """,
        int(user["sub"]),
    )
    if not client_id:
        raise HTTPException(404, "el usuario no tiene un perfil de cliente asociado")
    return await ml_controller.recommendation_feedback(
        request.app, int(client_id), payload.id_producto, payload.util
    )


@router.post("/knowledge")
async def add_knowledge(
    item: KnowledgeItem,
    request: Request,
    _=Depends(allow(1)),
):
    return await ml_controller.add_knowledge(request.app, item.text)


@router.get("/knowledge/sample")
async def knowledge_sample(
    request: Request,
    limit: int = 10,
    _=Depends(allow(1)),
):
    return await ml_controller.knowledge_sample(request.app, limit)


@router.post("/retrain")
async def retrain(
    request: Request,
    _=Depends(allow(1)),
):
    return await ml_controller.trigger_retrain(request.app)


@router.get("/model-status")
async def model_status(request: Request, sample: int = 10, _=Depends(allow(1))):
    """Estado interno del modelo CART para el panel de desarrollo /dev/inittest.

    Es introspección, no parte del flujo de recomendaciones: responde 404 salvo que
    APP_ENV esté en modo desarrollo. El panel es una herramienta de avance, así que
    puede exponer metadatos, dataset y cola de fine-tuning sin filtrarlos a otros roles.
    """
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    return await ml_dev.estado(request.app, knowledge_sample=sample)


@router.get("/model-runtime")
async def model_runtime(request: Request, limit: int = 4, _=Depends(allow(1))):
    """Observaciones recientes de inferencias CART; sólo admin y APP_ENV development."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    return await ml_dev.runtime_observations(request.app, limit=min(max(limit, 0), 4))


@router.get("/entrenamientos")
async def list_entrenamientos(request: Request, _=Depends(allow(1))):
    """Historial de reentrenamientos disparados desde el panel."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    return {"trabajos": ml_dev.trabajos()}


@router.post("/finetuning/dataset")
async def upload_dataset(request: Request, file: UploadFile = File(...), _=Depends(allow(1))):
    """Sube un CSV de entrenamiento. Lo valida y lo guarda; no entrena todavía."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    contenido = await file.read()
    try:
        return await ml_dev.subir_dataset(file.filename or "dataset.csv", contenido)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/finetuning/conocimiento")
async def encolar_conocimiento(request: Request, payload: KnowledgeItem, _=Depends(allow(1))):
    """Añade una entrada a la cola de fine-tuning."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    return {"encoladas": await ml_dev.encolar_conocimiento(request.app, [payload.text])}


@router.post("/finetuning/previsualizar")
async def preview_dataset(request: Request, payload: DatasetRef, _=Depends(allow(1))):
    """Evalúa temporalmente un CSV subido antes de permitir su reentrenamiento."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    try:
        return await ml_dev.previsualizar_dataset(request.app, payload.ruta)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/finetuning/reentrenar")
async def reentrenar(request: Request, payload: DatasetRef, _=Depends(allow(1))):
    """Lanza un reentrenamiento en segundo plano con el dataset indicado."""
    _exigir_dev()
    from ..controllers.modeloML import dev as ml_dev

    try:
        return await ml_dev.lanzar_reentrenamiento(request.app, payload.ruta)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
