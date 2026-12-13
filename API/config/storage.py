"""Almacenamiento MinIO con estructura de objetos controlada."""
from datetime import datetime
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

from fastapi import HTTPException, UploadFile
from minio import Minio
from PIL import Image

from .settings import settings


def _client() -> Minio:
    parsed = urlparse(settings.minio_endpoint)
    return Minio(
        parsed.netloc or parsed.path,
        access_key=settings.minio_access_key,
        secret_key=settings.minio_secret_key,
        secure=parsed.scheme == "https",
    )


async def connect_storage(app) -> None:
    client = _client()
    if not client.bucket_exists(settings.minio_bucket):
        client.make_bucket(settings.minio_bucket)
    app.state.minio = client


async def close_storage(app) -> None:
    return None


import re
import unicodedata

def _slugify(text: str) -> str:
    """Convierte texto con acentos y espacios en slug seguro para rutas de almacenamiento."""
    normalized = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    cleaned = re.sub(r"[^\w\-_]+", "_", normalized).strip("_")
    return cleaned.lower() or "general"


async def upload_image(app, file: UploadFile, owner_type: str, name: str = "archivo", role: str = "general") -> str:
    owner_norm = _slugify(owner_type)

    ext = Path(file.filename or "").suffix.lower()
    if ext and ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(415, "sólo se aceptan imágenes PNG, JPG o WEBP")

    try:
        raw_bytes = await file.read()
        if not raw_bytes:
            raise ValueError("archivo vacío o no recibido")
        image = Image.open(BytesIO(raw_bytes)).convert("RGB")
        content = BytesIO()
        image.save(content, "WEBP", optimize=True, quality=82)
    except Exception as exc:
        raise HTTPException(400, f"imagen inválida: {exc}") from exc

    content.seek(0)
    stamp = datetime.now().strftime("%d-%m-%Y")
    safe_name = _slugify(name) or "producto"
    safe_role = _slugify(role) or "general"
    source_name = _slugify(Path(file.filename or "").stem) or "imagen"

    # Indexación MinIO
    if owner_norm in {"employee", "empleado", "empleados"}:
        object_name = f"images/employee/{safe_name}_{safe_role}_{stamp}_{source_name}.webp"
    elif owner_norm in {"clients", "client", "cliente", "clientes"}:
        object_name = f"images/clients/{safe_name}_{safe_role}_{stamp}_{source_name}.webp"
    else:
        # Producto -> tipo (indexación por categoría previa o rol de tipo)
        tipo = safe_role if safe_role not in {"general", "products", "producto", "productos"} else owner_norm
        if tipo in {"products", "producto", "general"}:
            tipo = safe_role if safe_role not in {"products", "producto"} else "general"
        object_name = f"images/productos/{tipo}/{safe_name}_{stamp}_{source_name}.webp"

    app.state.minio.put_object(
        settings.minio_bucket,
        object_name,
        content,
        content.getbuffer().nbytes,
        "image/webp",
    )
    return object_name


def get_stored_file(app, object_name: str):
    """Obtiene el stream de un objeto almacenado en MinIO."""
    try:
        return app.state.minio.get_object(settings.minio_bucket, object_name)
    except Exception as exc:
        raise HTTPException(404, f"archivo no encontrado en almacenamiento: {exc}") from exc


async def upload_file(app, file: UploadFile, owner_type: str, name: str = "archivo", role: str = "general") -> str:
    """Documentos, datasets de finetuning y backups conservan su formato original."""
    owner_norm = _slugify(owner_type)
    raw = await file.read()
    ext = Path(file.filename or "").suffix.lower() or ".bin"
    safe = _slugify(name) or "archivo"
    safe_role = _slugify(role) or "general"
    stamp = datetime.now().strftime("%d-%m-%Y")

    prefix_map = {
        "employee": "documents/employee",
        "empleado": "documents/employee",
        "clients": "documents/clients",
        "cliente": "documents/clients",
        "finetuning": "aditional/finetuning",
        "backup": f"PG_backup/{datetime.now():%m}_bk",
    }
    prefix = prefix_map.get(owner_norm, f"documents/{owner_norm}")
    object_name = f"{prefix}/{safe}_{safe_role}_{stamp}{ext}"

    app.state.minio.put_object(
        settings.minio_bucket,
        object_name,
        BytesIO(raw),
        len(raw),
        file.content_type or "application/octet-stream",
    )
    return object_name
