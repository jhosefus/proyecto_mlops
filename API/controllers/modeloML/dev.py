"""Panel de desarrollo: introspección del modelo CART, su dataset y el fine-tuning.

Sólo para mostrar avance durante el desarrollo; nunca forma parte del flujo de
recomendaciones. `routes.recommendations` lo expone únicamente cuando APP_ENV=development
y para el administrador (rol 1).

Aquí no hay lógica de negocio: sólo se lee el estado real (artefactos en disco,
metadata.json, dataset de origen y la cola de fine-tuning en Redis) para que el panel
muestre lo que el modelo está usando *ahora*, no lo que debería estar usando.
"""
from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import re
import tempfile
import unicodedata
import uuid
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Optional

from ...config.cache import (
    FINETUNING_KEY,
    RECOMMENDATION_FEEDBACK_KEY,
    get_recommendation_feedback,
    get_runtime_observations,
    invalidate_pattern,
    push_knowledge,
)
from . import cart
from .features import FEATURE_NAMES
from .labels import LABELS, LABEL_ORDER

# Raíz del repo (API/controllers/modeloML/dev.py -> API/controllers/modeloML -> ...).
REPO_ROOT = Path(__file__).resolve().parents[3]
# Datasets subidos desde el panel. Está bajo initmodel/ para que .gitignore lo cubra.
UPLOADS_DIR = REPO_ROOT / "API" / "initmodel" / "uploads"

MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_UPLOAD_CHARS = 5_000_000
MIN_ROWS_TO_TRAIN = 10

# Columnas que el preprocesador sabe renombrar a los nombres canónicos.
_CATEGORIAS_CANONICAS = {"objetivo", "somatotipo", "nivel_experiencia"}
_SINONIMAS = {
    "hipertension", "sensibilidad_cafeina", "afeccion_renal", "afeccion_hepatica",
    "diabetes", "restriccion_azucar", "intolerancia_lactosa", "celiaquia", "vegano",
    "vegetariano", "objetivo", "imc", "edad", "somatotipo", "nivel_experiencia", "categoria",
}


def _iso(value: Any) -> Optional[str]:
    """Normaliza a ISO-8601 lo que venga de metadata.json (str o datetime)."""
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)


def _mtime(path: Path) -> Optional[str]:
    try:
        return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc).isoformat()
    except OSError:
        return None


def _sha256(path: Path) -> Optional[str]:
    try:
        digest = hashlib.sha256()
        with open(path, "rb") as fh:
            for bloque in iter(lambda: fh.read(65536), b""):
                digest.update(bloque)
        return digest.hexdigest()
    except OSError:
        return None


def _csv_filas(path: Path) -> Optional[int]:
    """Filas de datos (sin cabecera). None si el archivo no existe o no es legible."""
    try:
        with open(path, newline="", encoding="utf-8-sig") as fh:
            return max(0, sum(1 for _ in csv.reader(fh)) - 1)
    except (OSError, UnicodeDecodeError, csv.Error):
        return None


def artefactos() -> list[dict]:
    """Los dos archivos del modelo, con tamaño y fecha en disco."""
    info = []
    for nombre in (cart.MODEL_FILENAME, cart.META_FILENAME):
        path = cart.ARTIFACTS_DIR / nombre
        existe = path.is_file()
        info.append(
            {
                "nombre": nombre,
                "existe": existe,
                "bytes": path.stat().st_size if existe else None,
                "modificado_en": _mtime(path) if existe else None,
            }
        )
    return info


def _resolver_dataset(origen: Optional[str]) -> Optional[Path]:
    """Los datasets se registran con ruta relativa al repo (p. ej. API/initmodel/x.csv)."""
    if not origen:
        return None
    path = Path(origen)
    return path if path.is_absolute() else REPO_ROOT / path


def dataset(meta: Optional[dict]) -> dict:
    """El dataset con el que se entrenó, comparado contra el que hay en disco ahora.

    Detecta la deriva más común durante el desarrollo: reentrenar sin reemplazar el
    CSV, o editar el CSV después de entrenar y creer que el modelo ya lo vio.
    """
    preprocess = (meta or {}).get("preprocess_report") or {}
    origen = (meta or {}).get("dataset") or preprocess.get("dataset_origen")
    path = _resolver_dataset(origen)
    sha_entrenamiento = (meta or {}).get("dataset_sha256")

    actual = {
        "origen": origen,
        "existe": bool(path and path.is_file()),
        "bytes": None,
        "modificado_en": None,
        "sha256_actual": None,
        "filas_actuales": None,
        "coincide_con_entrenamiento": None,
    }
    if path and path.is_file():
        actual["bytes"] = path.stat().st_size
        actual["modificado_en"] = _mtime(path)
        actual["sha256_actual"] = _sha256(path)
        actual["filas_actuales"] = _csv_filas(path)
        if sha_entrenamiento:
            actual["coincide_con_entrenamiento"] = actual["sha256_actual"] == sha_entrenamiento

    return {
        "origen": origen,
        "ruta_absoluta": str(path) if path else None,
        "sha256_entrenamiento": sha_entrenamiento,
        "filas_entrenamiento": (meta or {}).get("rows"),
        "distribucion_clases": (meta or {}).get("class_distribution"),
        "desequilibrio": (meta or {}).get("imbalance_ratio"),
        "limpieza": {
            "filas_antes": preprocess.get("filas_antes"),
            "filas_despues": preprocess.get("filas_despues"),
            "duplicados_eliminados": preprocess.get("duplicados_eliminados"),
            "etiquetas_invalidas_descartadas": preprocess.get("etiquetas_invalidas_descardas"),
            "rangos_invalidos_corregidos": preprocess.get("rangos_invalidos_corregidos"),
            "nulos_por_columna": preprocess.get("nulos_por_columna"),
            "imputacion": preprocess.get("imputacion"),
        },
        "en_disco": actual,
    }


async def finetuning(app, sample: int = 10) -> dict:
    """Cola de conocimiento pendiente de usar en el próximo fine-tuning.

    Viene de POST /recommendations/knowledge. Redis es la única fuente: si el
    fine-tuning ya se consumió, la lista simplemente está vacía.
    """
    redis = getattr(app.state, "redis", None)
    if not redis:
        return {"disponible": False, "pendientes": 0, "clave": FINETUNING_KEY, "muestras": []}
    try:
        pendientes = await redis.llen(FINETUNING_KEY)
        items = await redis.lrange(FINETUNING_KEY, 0, max(0, sample - 1))
        return {
            "disponible": True,
            "pendientes": int(pendientes or 0),
            "clave": FINETUNING_KEY,
            "muestras": list(items),
        }
    except Exception as exc:
        print(f"[ML WARN] No se pudo leer la cola de fine-tuning: {exc}")
        return {
            "disponible": False,
            "pendientes": 0,
            "clave": FINETUNING_KEY,
            "muestras": [],
            "error": str(exc),
        }


async def estado(app, knowledge_sample: int = 10) -> dict:
    """Payload completo del panel /dev/inittest."""
    model, meta = cart.load_model()
    metrics = (meta or {}).get("metrics") or {}
    params = (meta or {}).get("params") or {}

    return {
        "disponible": model is not None,
        "version": (meta or {}).get("version"),
        "entrenado_en": _iso((meta or {}).get("trained_at")),
        "directorio_artefactos": str(cart.ARTIFACTS_DIR),
        "artefactos": artefactos(),
        "filas": (meta or {}).get("rows"),
        "distribucion_clases": (meta or {}).get("class_distribution"),
        "desequilibrio": (meta or {}).get("imbalance_ratio"),
        "hiperparametros": params,
        "metricas": {
            "accuracy": metrics.get("accuracy"),
            "precision_weighted": metrics.get("precision_weighted"),
            "recall_weighted": metrics.get("recall_weighted"),
            "f1_weighted": metrics.get("f1_weighted"),
            "f1_macro": metrics.get("f1_macro"),
            "cv_f1_weighted": metrics.get("cv_f1_weighted"),
            "reporte_por_clase": metrics.get("report"),
            "matriz_confusion": metrics.get("confusion_matrix"),
        },
        "split": (meta or {}).get("split"),
        "defaults": (meta or {}).get("defaults"),
        "features": list(FEATURE_NAMES),
        "labels": LABELS,
        "dataset": dataset(meta),
        "finetuning": await finetuning(app, knowledge_sample),
        "entrenamientos": trabajos(),
    }


async def runtime_observations(app, limit: int = 100) -> dict:
    """Lecturas recientes del vector que CART recibió desde perfiles de PostgreSQL."""
    events = await get_runtime_observations(app, limit)
    return {
        "eventos": events,
        "retencion": "Hasta 200 inferencias recientes; Redis las conserva por 24 horas.",
        "actualizado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }


# ---------------------------------------------------------------------------
# Fine-tuning y reentrenamiento desde el panel
# ---------------------------------------------------------------------------


@dataclass
class Trabajo:
    """Un reentrenamiento en curso. `progreso` avanza por fases, no por porcentaje real."""

    id: str
    dataset: str
    estado: str = "pendiente"          # pendiente | ejecutando | completado | error
    fase: str = "En cola"
    progreso: int = 0
    mensaje: str = "Esperando turno"
    iniciada_en: Optional[str] = None
    terminada_en: Optional[str] = None
    resultado: Optional[dict] = None
    error: Optional[str] = None
    eventos: list = field(default_factory=list)

    def marcar(self, fase: str, progreso: int, mensaje: str) -> None:
        self.fase = fase
        self.progreso = progreso
        self.mensaje = mensaje
        # El historial guarda fase y progreso para que el panel pueda pintar la línea
        # de tiempo aunque el mensaje se sobreescriba en la fase siguiente.
        self.eventos.append(
            {
                "en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "fase": fase,
                "progreso": progreso,
                "mensaje": mensaje,
            }
        )


_TRABAJOS: dict[str, Trabajo] = {}
_MAX_TRABAJOS = 20
# Entrenar y renombrar son operaciones de disco: se serializan para que dosUTS
# peticiones simultáneas no peleen por los mismos artefactos.
_TRABAJO_LOCK = asyncio.Lock()


def trabajos() -> list[dict]:
    """Historial de reentrenamientos, el más reciente primero."""
    return [asdict(t) for t in sorted(_TRABAJOS.values(), key=lambda t: t.id, reverse=True)]


def _normalizar_columna(nombre: str) -> str:
    """Reduce una cabecera a su nombre canónico.

    Debe tolerar lo mismo que el preprocesador: acentos, espacios y mayúsculas
    ("Afección Renal" -> "afeccion_renal", "Nivel de Experiencia" ->
    "nivel_experiencia"). Si dos columnas colapsan a la misma, la segunda se descarta.
    """
    sin_espacios = re.sub(r"[\s\-]+", "_", str(nombre).strip().lower())
    plano = unicodedata.normalize("NFKD", sin_espacios).encode("ascii", "ignore").decode("ascii")
    plano = re.sub(r"[^a-z0-9_]", "", plano)
    plano = re.sub(r"_+", "_", plano).strip("_")

    if plano in _ALIAS_COLUMNAS:
        return _ALIAS_COLUMNAS[plano]

    # Sin separador: "nivel_de_experiencia" y "niveleexperiencia" son la misma columna.
    compacto = plano.replace("_", "")
    for canonico in sorted(_SINONIMAS, key=len, reverse=True):
        if compacto == canonico.replace("_", ""):
            return canonico
    return plano


# Vocabulario del preprocesador: las cabeceras de un CSV real pueden venir en
# cualquiera de estas variantes y deben colapsar al nombre canónico.
_ALIAS_COLUMNAS = {
    "nivel_de_experiencia": "nivel_experiencia",
    "nivel_de_experiencia_": "nivel_experiencia",
    "nivel_experiencia": "nivel_experiencia",
    "nivel_experiencias": "nivel_experiencia",
    "nivel": "nivel_experiencia",
    "experiencia": "nivel_experiencia",
    "somatotipo": "somatotipo",
    "tipo_somatotipo": "somatotipo",
    "somatipos": "somatotipo",
    "objetivo": "objetivo",
    "objetivos": "objetivo",
    "objetivo_fisico": "objetivo",
    "meta": "objetivo",
    "categoria": "categoria",
    "categorias": "categoria",
    "categoria_tecnica": "categoria",
    "tecnica": "categoria",
    "etiqueta": "categoria",
    "label": "categoria",
    "imc": "imc",
    "indice_masa_corporal": "imc",
    "edad": "edad",
}


def _validar_dataset(texto: str) -> dict:
    """Comprueba cabeceras y filas con la stdlib. No requiere pandas en el proceso."""
    reader = csv.DictReader(io.StringIO(texto))
    if not reader.fieldnames:
        raise ValueError("El archivo no tiene cabecera de columnas.")

    # Columnas original -> canónico, para poder leer la etiqueta aunque llegue acentuada.
    mapa = {original: _normalizar_columna(original) for original in reader.fieldnames}
    canonicas = set(mapa.values())
    if not canonicas & {"categoria", "categoría"}:
        raise ValueError(
            "Falta la columna 'categoria' con la etiqueta H1-H4 de cada fila."
        )

    filas = 0
    etiquetas: dict[str, int] = {}
    invalidas = 0
    for fila in reader:
        filas += 1
        valor = next(
            (v for k, v in fila.items() if mapa.get(k) == "categoria" and v), ""
        )
        crudo = str(valor).strip().upper()
        if crudo in LABEL_ORDER:
            etiquetas[crudo] = etiquetas.get(crudo, 0) + 1
        else:
            invalidas += 1

    if filas == 0:
        raise ValueError("El archivo no tiene filas de datos.")

    validas = sum(etiquetas.values())
    if validas == 0:
        raise ValueError(
            "Ninguna fila tiene una etiqueta válida. Se esperaba H1, H2, H3 o H4 en la columna "
            "'categoria'."
        )

    return {
        "filas": filas,
        "filas_utiles": validas,
        "filas_invalidas": invalidas,
        "etiquetas": dict(sorted(etiquetas.items())),
        "columnas": sorted(canonicas),
    }


def _ruta_repo(path: Path) -> str:
    """Ruta relativa al repo cuando se puede, absoluta si el archivo está fuera."""
    try:
        return str(path.relative_to(REPO_ROOT))
    except ValueError:
        return str(path)


def _nombre_seguro(nombre: str) -> str:
    base = Path(str(nombre or "dataset.csv")).name
    base = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._") or "dataset.csv"
    if not base.lower().endswith(".csv"):
        base = f"{base}.csv"
    return base[:120]


async def subir_dataset(nombre: str, contenido: bytes) -> dict:
    """Guarda un CSV de entrenamiento y lo valida. No dispara entrenamiento."""
    if not nombre.lower().endswith(".csv"):
        raise ValueError("Sólo se aceptan archivos .csv")
    if not contenido:
        raise ValueError("El archivo está vacío")
    if len(contenido) > MAX_UPLOAD_BYTES:
        raise ValueError(
            f"El archivo pesa {len(contenido) / 1_048_576:.1f} MB y el máximo son "
            f"{MAX_UPLOAD_BYTES / 1_048_576:.0f} MB"
        )

    try:
        texto = contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            texto = contenido.decode("latin-1")
        except UnicodeDecodeError as exc:
            raise ValueError("El archivo no es texto legible (se esperaba UTF-8)") from exc
    if len(texto) > MAX_UPLOAD_CHARS:
        raise ValueError("El archivo tiene demasiadas filas; divídelo antes de subirlo")

    validacion = _validar_dataset(texto)

    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    destino = UPLOADS_DIR / f"{datetime.now(timezone.utc):%Y%m%d-%H%M%S}_{_nombre_seguro(nombre)}"
    destino.write_text(texto, encoding="utf-8")

    return {
        "archivo": destino.name,
        "ruta_relativa": _ruta_repo(destino),
        "bytes": destino.stat().st_size,
        "sha256": _sha256(destino),
        "subido_en": _mtime(destino),
        "validacion": validacion,
        "entrenable": validacion["filas_utiles"] >= MIN_ROWS_TO_TRAIN,
        "minimo_filas": MIN_ROWS_TO_TRAIN,
    }


def _previsualizar_dataset(ruta: Path, feedback_rows: list[dict] | None = None) -> dict:
    """Entrena en un directorio temporal para estimar el impacto sin publicar modelo."""
    preprocess, train_cart = _cargar_pipeline()
    with tempfile.TemporaryDirectory(prefix="bolfitness-ml-preview-") as temporary:
        temp = Path(temporary)
        processed = temp / "dataset_procesado.csv"
        dataset_path = ruta
        if feedback_rows:
            import pandas as pd

            base = preprocess.load_dataset(ruta)
            additions = pd.DataFrame(feedback_rows)
            dataset_path = temp / "dataset_con_opiniones.csv"
            pd.concat([base, additions], ignore_index=True).to_csv(dataset_path, index=False)
        df, report = preprocess.run(dataset_path, processed)
        if len(df) < MIN_ROWS_TO_TRAIN:
            raise ValueError(
                f"Tras limpiar quedan {len(df)} filas utilizables; se necesitan al menos "
                f"{MIN_ROWS_TO_TRAIN} para estimar el entrenamiento."
            )
        candidate = train_cart.train(
            df, dataset_path, temp / "artifacts", processed, report
        )

    _, current_meta = cart.load_model()
    current_metrics = (current_meta or {}).get("metrics") or {}
    current_f1 = current_metrics.get("f1_weighted")
    candidate_f1 = candidate.get("f1_weighted")
    labels_current = (current_meta or {}).get("class_distribution") or {}
    # `train()` deja el metadata temporal fuera del disco del modelo activo; la
    # distribución de la candidatura se reconstruye del dataset ya limpiado.
    labels_candidate = {
        str(label): int(count)
        for label, count in df["categoria"].value_counts().to_dict().items()
    }
    if current_f1 is None:
        utilidad = "sin_referencia"
        delta = None
    else:
        delta = float(candidate_f1) - float(current_f1)
        utilidad = "mejora" if delta > 0.01 else "baja" if delta < -0.01 else "similar"

    return {
        "filas_originales": int(report.get("filas_antes", len(df))),
        "opiniones_clientes_incluidas": len(feedback_rows or []),
        "filas_utilizables": int(len(df)),
        "filas_descartadas": max(0, int(report.get("filas_antes", len(df))) - len(df)),
        "duplicados_eliminados": int(report.get("duplicados_eliminados", 0)),
        "etiquetas_invalidas": int(report.get("etiquetas_invalidas_descartadas", 0)),
        "distribucion_clases": labels_candidate,
        "clases_nuevas": sorted(set(labels_candidate) - set(labels_current)),
        "clases_sin_datos": sorted(set(LABEL_ORDER) - set(labels_candidate)),
        "desbalance_actual": (current_meta or {}).get("imbalance_ratio"),
        "desbalance_nuevo": max(labels_candidate.values()) / min(labels_candidate.values()),
        "modelo_actual": {
            "accuracy": current_metrics.get("accuracy"),
            "f1_weighted": current_f1,
            "filas": (current_meta or {}).get("rows"),
        } if current_meta else None,
        "candidato": {
            "accuracy": candidate.get("accuracy"),
            "f1_weighted": candidate_f1,
            "filas": candidate.get("filas_entrenadas"),
        },
        "delta_f1_weighted": delta,
        "utilidad_estimada": utilidad,
        "nota": (
            "Estimación preliminar: cada resultado usa su propia partición de prueba. "
            "La comparación orienta, pero no garantiza el desempeño futuro."
        ),
    }


async def previsualizar_dataset(app, ruta_relativa: str) -> dict:
    """Evalúa una carga CSV temporalmente y nunca reemplaza artefactos activos."""
    ruta = Path(ruta_relativa)
    if not ruta.is_absolute():
        ruta = REPO_ROOT / ruta
    uploads_root = UPLOADS_DIR.resolve()
    try:
        ruta_resuelta = ruta.resolve(strict=True)
        ruta_resuelta.relative_to(uploads_root)
    except (OSError, ValueError) as exc:
        raise ValueError("El archivo de análisis debe ser un CSV subido desde este panel.") from exc
    if not ruta_resuelta.is_file() or ruta_resuelta.suffix.lower() != ".csv":
        raise ValueError("No se encontró un CSV válido para analizar.")
    feedback = await get_recommendation_feedback(app)
    return await asyncio.to_thread(
        _previsualizar_dataset, ruta_resuelta, [item["sample"] for item in feedback.values()]
    )


async def encolar_conocimiento(app, items: list[str]) -> int:
    """Mete filas en la cola de fine-tuning (una entrada por fila del CSV)."""
    count = 0
    for item in items:
        texto = (item or "").strip()
        if texto:
            await push_knowledge(app, texto)
            count += 1
    return count


def _cargar_pipeline():
    """Importa pandas/sklearn sólo cuando hace falta.

    El entrenamiento no es parte del arranque de la API: si el entorno no tiene las
    dependencias de ML, el trabajo debe fallar con un mensaje claro, no al importar.
    """
    from . import preprocess, train_cart

    return preprocess, train_cart


async def _ejecutar_trabajo(app, trabajo: Trabajo, ruta: Path) -> None:
    trabajo.estado = "ejecutando"
    trabajo.iniciada_en = datetime.now(timezone.utc).isoformat(timespec="seconds")
    procesado = UPLOADS_DIR / f"{ruta.stem}_procesado.csv"

    try:
        preprocess, train_cart = _cargar_pipeline()
        feedback_snapshot = await get_recommendation_feedback(app)
        dataset_entrenamiento = ruta
        if feedback_snapshot:
            import pandas as pd

            base = preprocess.load_dataset(ruta)
            additions = pd.DataFrame([item["sample"] for item in feedback_snapshot.values()])
            dataset_entrenamiento = UPLOADS_DIR / f"{ruta.stem}_feedback_{trabajo.id}.csv"
            await asyncio.to_thread(
                lambda: pd.concat([base, additions], ignore_index=True).to_csv(dataset_entrenamiento, index=False)
            )

        trabajo.marcar("Limpiando datos", 15, "Normalizando columnas, nulos y duplicados")
        df, report = await asyncio.to_thread(preprocess.run, dataset_entrenamiento, procesado)
        trabajo.marcar(
            "Limpiando datos", 30,
            f"{len(df)} filas después de limpiar; {len(feedback_snapshot)} opiniones aceptadas",
        )

        if len(df) < MIN_ROWS_TO_TRAIN:
            # `df` sólo trae las filas que el preprocesador conservó; el informe de
            # limpieza explica dónde se perdieron, que es lo que el usuario debe leer.
            perdidos = report.get("filas_antes", "?") if isinstance(report, dict) else "?"
            raise ValueError(
                f"Solo quedaron {len(df)} filas utilizables de {perdidos} y se necesitan al menos "
                f"{MIN_ROWS_TO_TRAIN}. Revisa que las columnas de restricciones no vengan vacías "
                f"y que la columna Categoria use H1, H2, H3 o H4."
            )

        trabajo.marcar("Entrenando", 45, "Buscando la mejor configuración del árbol")
        # train() limpia, entrena, evalúa y publica los artefactos en una sola llamada;
        # el progreso se reporta por fases, no por porcentaje de cómputo real.
        resumen = await asyncio.to_thread(
            train_cart.train, df, dataset_entrenamiento, cart.ARTIFACTS_DIR, procesado, report
        )

        trabajo.marcar("Evaluando", 95, f"Accuracy {resumen.get('accuracy', 0):.1%}")
        # El modelo nuevo se recarga solo por mtime, pero la caché de recomendaciones
        # guardaría productos del modelo anterior: se limpia al publicar.
        await invalidate_pattern(app, "ml:recommendations:*")
        if feedback_snapshot:
            redis = getattr(app.state, "redis", None)
            if redis:
                for field, original in feedback_snapshot.items():
                    current = await redis.hget(RECOMMENDATION_FEEDBACK_KEY, field)
                    if current:
                        try:
                            import json
                            if json.loads(current) == original:
                                await redis.hdel(RECOMMENDATION_FEEDBACK_KEY, field)
                        except (TypeError, ValueError):
                            continue

        trabajo.estado = "completado"
        trabajo.progreso = 100
        trabajo.fase = "Completado"
        trabajo.mensaje = (
            f"Modelo publicado con {len(df)} filas "
            f"(accuracy {resumen.get('accuracy', 0):.1%})"
        )
        trabajo.resultado = {
            "accuracy": resumen.get("accuracy"),
            "f1_weighted": resumen.get("f1_weighted"),
            "profundidad": resumen.get("profundidad"),
            "hojas": resumen.get("hojas"),
            "mejores_parametros": resumen.get("mejores_parametros"),
            "importancia_top5": [
                {"feature": n, "importancia": v} for n, v in (resumen.get("importancia_top5") or [])
            ],
            "filas_entrenadas": len(df),
            "opiniones_clientes_incluidas": len(feedback_snapshot),
        }
    except Exception as exc:  # el fallo va al panel, no a la request
        trabajo.estado = "error"
        trabajo.fase = "Error"
        trabajo.mensaje = str(exc)
        trabajo.error = f"{type(exc).__name__}: {exc}"
    finally:
        if "dataset_entrenamiento" in locals() and dataset_entrenamiento != ruta:
            dataset_entrenamiento.unlink(missing_ok=True)
        trabajo.terminada_en = datetime.now(timezone.utc).isoformat(timespec="seconds")


async def lanzar_reentrenamiento(app, ruta_relativa: str) -> dict:
    """Arranca un reentrenamiento en segundo plano y devuelve el trabajo de inmediato."""
    ruta = Path(ruta_relativa)
    if not ruta.is_absolute():
        ruta = REPO_ROOT / ruta
    if not ruta.is_file():
        raise ValueError("No se encuentra el dataset indicado")

    trabajo = Trabajo(id=uuid.uuid4().hex[:8], dataset=_ruta_repo(ruta))
    _TRABAJOS[trabajo.id] = trabajo
    # Poda del historial: sólo se conservan los N más recientes.
    for viejo in sorted(_TRABAJOS, key=lambda k: _TRABAJOS[k].id)[: max(0, len(_TRABAJOS) - _MAX_TRABAJOS)]:
        _TRABAJOS.pop(viejo, None)

    tarea = asyncio.create_task(_ejecutar_trabajo(app, trabajo, ruta))
    # Referencia viva para que el event loop no recolecte la tarea a mitad del entrenamiento.
    _TAREAS.add(tarea)
    tarea.add_done_callback(_TAREAS.discard)

    return asdict(trabajo)


_TAREAS: set[asyncio.Task] = set()
