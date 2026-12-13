"""Modelo CART entrenado: carga de artefactos, predicción y validación de stock.

Artefactos generados por train_cart.py en `artifacts/`:
  - modelo_cart.pkl: DecisionTreeClassifier entrenado (pickle)
  - metadata.json:   feature_names, defaults (medianas), métricas, versión, fecha
El archivo se recarga automáticamente si train_cart.py lo regenera.
"""
from __future__ import annotations

import json
import pickle
import unicodedata
from pathlib import Path

from ...config.db import fetch_all
from . import features as feature_builder
from . import stock
from .labels import LABEL_ORDER, category_key

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
MODEL_FILENAME = "modelo_cart.pkl"
META_FILENAME = "metadata.json"

_state: dict = {"model": None, "meta": None, "stamp": None}


def _stamp(directory: Path):
    try:
        return (
            (directory / MODEL_FILENAME).stat().st_mtime_ns,
            (directory / META_FILENAME).stat().st_mtime_ns,
        )
    except OSError:
        return None


def load_model(artifacts_dir=None) -> tuple[object | None, dict | None]:
    """(modelo, metadata) o (None, None) si no hay artefactos o no se pueden leer."""
    directory = Path(artifacts_dir) if artifacts_dir else ARTIFACTS_DIR
    stamp = _stamp(directory)
    if stamp is None:
        _state.update(model=None, meta=None, stamp=None)
        return None, None
    if _state["stamp"] == stamp and _state["model"] is not None:
        return _state["model"], _state["meta"]
    try:
        with open(directory / MODEL_FILENAME, "rb") as fh:
            model = pickle.load(fh)
        with open(directory / META_FILENAME, encoding="utf-8") as fh:
            meta = json.load(fh)
    except Exception as exc:  # artefacto corrupto o incompatible: degradar sin tumbar la API
        print(f"[ML WARN] No se pudieron cargar los artefactos CART: {exc}")
        return None, None
    _state.update(model=model, meta=meta, stamp=stamp)
    return model, meta


def predict_category(profile: dict, artifacts_dir=None) -> tuple[str | None, dict | None]:
    """Predice la categoría técnica para un perfil. -> (etiqueta|None, metadata|None).

    None significa "sin modelo utilizable": el llamador debe resolver con las
    reglas (fallback por objetivo). Jamás devuelve una etiqueta fuera de LABEL_ORDER.
    """
    model, meta = load_model(artifacts_dir)
    if model is None or meta is None:
        return None, None
    names = meta.get("feature_names")
    if names != feature_builder.feature_names():
        # El modelo fue entrenado con otra versión del código de features.
        print("[ML WARN] feature_names del modelo no coinciden con el código actual; se ignora la predicción.")
        return None, meta
    try:
        vector = feature_builder.build_feature_vector(profile, meta.get("defaults"), names)
        predicted = str(model.predict([vector])[0])
    except Exception as exc:
        print(f"[ML WARN] Error al predecir con el modelo CART: {exc}")
        return None, meta
    runtime_meta = dict(meta)
    try:
        probabilities = model.predict_proba([vector])[0]
        confidence = float(max(probabilities))
    except Exception:
        confidence = None
    runtime_meta["_runtime"] = {
        "features": {name: float(value) for name, value in zip(names, vector)},
        "confidence": confidence,
    }
    return (predicted if predicted in LABEL_ORDER else None), runtime_meta


def model_info(meta: dict | None) -> dict:
    return {
        "disponible": meta is not None,
        "entrenado_en": (meta or {}).get("trained_at"),
        "version": (meta or {}).get("version"),
        "accuracy": (meta or {}).get("metrics", {}).get("accuracy"),
    }


def _normalize(text: str) -> str:
    stripped = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    return " ".join(stripped.lower().split())


async def _category_ids(app, labels: list[str]) -> dict[int, str]:
    """{id_categoria: etiqueta_tecnica} para las etiquetas pedidas (por nombre normalizado)."""
    wanted = {}
    for label in labels:
        key = category_key(label)
        if key:
            wanted[key] = label
    if not wanted:
        return {}
    rows = await fetch_all(app, "SELECT id_categoria, nombre FROM categorias")
    mapping: dict[int, str] = {}
    for row in rows:
        label = wanted.get(_normalize(row["nombre"]))
        if label:
            mapping[row["id_categoria"]] = label
    return mapping


async def _products_by_categories(app, category_ids: list[int], limit: int) -> list[dict]:
    """Productos de esas categorías con stock REALMENTE vendible (lotes no vencidos).

    `productos.stock_total` no alcanza como filtro: un producto puede tener
    stock_total > 0 y no ser vendible si su stock restante está en lotes vencidos.
    La verdad por unidad está en `lotes` (ver stock.py).
    """
    if not category_ids or limit <= 0:
        return []
    rows = await fetch_all(
        app,
        f"""
        SELECT
            p.id_producto,
            p.nombre,
            p.url_imagen,
            p.precio_venta_base::float AS precio,
            p.puntos_por_unidad,
            COALESCE(AVG(r.calificacion), 0)::float AS avg_rating,
            p.id_categoria,
            c.nombre AS categoria
        FROM productos p
        JOIN categorias c USING (id_categoria)
        LEFT JOIN resenas_comentarios r USING (id_producto)
        CROSS JOIN LATERAL (
            SELECT COALESCE(SUM(l.cantidad_actual), 0)::int AS unidades
            FROM lotes l
            WHERE l.id_producto = p.id_producto
              AND {stock.LOTE_VENDIBLE_SQL}
        ) s
        WHERE p.id_categoria = ANY($1) AND s.unidades > 0
        GROUP BY p.id_producto, c.nombre, s.unidades
        ORDER BY avg_rating DESC, s.unidades DESC, p.precio_venta_base ASC
        LIMIT $2
        """,
        category_ids,
        limit,
    )
    return [dict(row) for row in rows]


def plan_consulta(categoria: str | None, allowed: tuple[str, ...]) -> list[str]:
    """Orden en que se consultan las categorías técnicas: la resuelta primero.

    Luego el resto de etiquetas permitidas, en el orden estable de LABEL_ORDER, para
    completar los cupos que falten. Nunca devuelve una etiqueta fuera de `allowed`:
    `categoria` es la resuelta por rules.resolve_category, que ya respeta el filtrado
    clínico/dietético. Lista vacía = no hay nada permitido que consultar.
    """
    if not categoria:
        return []
    return [categoria] + [label for label in allowed if label != categoria]


async def compatible_products(app, categoria: str | None, allowed: tuple[str, ...], limit: int = 8) -> list[dict]:
    """Productos con stock vendible compatibles con las restricciones.

    1) categoría técnica predicha/recomendada primero, con prioridad sobre las demás;
    2) si faltan cupos, el resto de categorías permitidas (siempre dentro de `allowed`).

    Se consulta una categoría por vez para que el cupo restante se reparta de forma
    predecible y para que el orden sea verificable; así ninguna categoría de respaldo
    puede acaparar los cupos de otra.
    """
    if limit <= 0:
        return []

    order = plan_consulta(categoria, allowed)
    if not order:
        return []

    category_map = await _category_ids(app, order)
    id_por_label: dict[str, int] = {}
    for category_id, label in category_map.items():
        id_por_label.setdefault(label, category_id)

    products: list[dict] = []
    for label in order:
        if len(products) >= limit:
            break
        category_id = id_por_label.get(label)
        if category_id is None:
            # La categoría técnica no existe en `categorias` (nada que ofrecer).
            continue
        for product in await _products_by_categories(app, [category_id], limit - len(products)):
            product["categoria_tecnica"] = label
            products.append(product)

    return products
