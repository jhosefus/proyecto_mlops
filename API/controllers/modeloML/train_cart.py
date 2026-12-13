"""Entrenamiento del árbol CART (sklearn DecisionTreeClassifier) — reproducible.

Flujo: preprocess -> split (random_state=42, estratificado cuando es posible) ->
búsqueda modesta de hiperparámetros -> métricas -> guardado de modelo + metadata.

También cuenta productos vendibles por categoría y actualiza el caché de Redis
para que el modelo siempre tenga la información del catálogo vigente.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pickle
import sys
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parents[3]
MODELO_DIR = Path(__file__).resolve().parent
for path in (ROOT, MODELO_DIR):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from API.controllers.modeloML.preprocess import run as run_preprocess  # noqa: E402
from API.controllers.modeloML.features import build_feature_vector, build_matrix, feature_names  # noqa: E402
from API.controllers.modeloML.labels import LABEL_ORDER  # noqa: E402
from API.config.db import fetch_all, fetch_row  # noqa: E402
from API.config.cache import push_knowledge  # noqa: E402

DEFAULT_DATASET = ROOT / "API" / "initmodel" / "dataset.csv"
DEFAULT_ARTIFACTS = MODELO_DIR / "artifacts"
DEFAULT_PROCESSED = MODELO_DIR / "processed" / "dataset_procesado.csv"

RANDOM_STATE = 42
TEST_SIZE = 0.2


def _sha256(path: Path) -> str | None:
    """Calcula el hash SHA-256 de un archivo."""
    try:
        digest = hashlib.sha256()
        with open(path, "rb") as fh:
            for bloque in iter(lambda: fh.read(65536), b""):
                digest.update(bloque)
        return digest.hexdigest()
    except OSError:
        return None


# Búsqueda acotada: prioriza árboles pequeños y explicables
PARAM_GRID = {
    "criterion": ["gini", "entropy"],
    "max_depth": [2, 3, 4, 5, None],
    "min_samples_split": [2, 5, 10],
    "min_samples_leaf": [1, 2, 5],
    "ccp_alpha": [0.0, 0.001, 0.01],
}


def _normalize(text: str) -> str:
    """Normalizar texto: quitar acentos, minúsculas, espacios múltiples."""
    import unicodedata
    stripped = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    return " ".join(stripped.lower().split())


def label_to_tech_label(norm_cat: str) -> str | None:
    """Mapear nombre de categoría normalizado a etiqueta técnica H1..H4.

    Las categorías en la BD son nombres completos como "Proteína aislada de suero".
    Las etiquetas técnicas del modelo son H1..H4 con nombres normalizados
    "proteina aislada de suero", etc. (ver labels.py LABELS).
    """
    from API.controllers.modeloML.labels import LABELS

    for label, entry in LABELS.items():
        if entry["categoria"] == norm_cat:
            return label
    return None


async def _count_vendible_products_per_category(app) -> dict[str, int]:
    """Count vendible products per technical category (H1..H4).

    Un producto es vendible si tiene al menos un lote con
    cantidad_actual > 0 y fecha_vencimiento >= CURRENT_DATE.

    Returns: dict mapping label H1..H4 -> total unidades vendibles.
    """
    # Obtener todas las categorías y mapear nombre normalizado -> id_categoria
    cats = await fetch_all(app, "SELECT id_categoria, nombre FROM categorias")
    norm_to_id: dict[str, int] = {}
    for c in cats:
        norm = _normalize(c["nombre"])
        norm_to_id[norm] = c["id_categoria"]

    # Contar productos vendibles por categoría
    rows = await fetch_all(
        app,
        """
        SELECT p.id_categoria, COALESCE(SUM(l.cantidad_actual), 0) AS unidades
        FROM productos p
        JOIN lotes l ON l.id_producto = p.id_producto
        WHERE l.cantidad_actual > 0 AND l.fecha_vencimiento >= CURRENT_DATE
        GROUP BY p.id_categoria
        """,
    )

    # Mapear unidades a etiquetas H1..H4
    mapping: dict[str, int] = {label: 0 for label in LABEL_ORDER}
    for row in rows:
        cat_name = await fetch_row(
            app, "SELECT nombre FROM categorias WHERE id_categoria = $1", row["id_categoria"]
        )
        if cat_name:
            norm = _normalize(cat_name["nombre"])
            label = label_to_tech_label(norm)
            if label and label in mapping:
                mapping[label] = row["unidades"]
    return mapping


async def _update_product_count_in_redis(app, product_counts: dict[str, int]) -> None:
    """Almacenar el conteo de productos vendibles por categoría en Redis.

    La clave es `ml:product:counts` y los datos se guardan como JSON.
    Esto permite al modelo y a las recomendaciones saber cuántos productos
    vigentes hay disponibles por categoría técnica.
    """
    import json as _json
    key = "ml:product:counts"
    await app.state.redis.set(key, _json.dumps(product_counts), ex=3600)
    # También push a la cola de conocimiento para fine-tuning
    await push_knowledge(app, f"product_count_update:{_json.dumps(product_counts)}")


async def _post_train_cache_update(app) -> None:
    """Después del entrenamiento, actualizar el caché de Redis con conteo de productos.

    Este paso asegura que después de cada reentrenamiento, el sistema tenga
    información actualizada de cuántos productos vigentes hay por categoría,
    vinculando el catálogo de productos con el modelo predictivo.
    """
    product_counts = await _count_vendible_products_per_category(app)
    await _update_product_count_in_redis(app, product_counts)
    print(f"[ML] Product counts updated in Redis: {product_counts}")


def model_info(meta: dict | None) -> dict:
    return {
        "disponible": meta is not None,
        "entrenado_en": (meta or {}).get("trained_at"),
        "version": (meta or {}).get("version"),
        "accuracy": (meta or {}).get("metrics", {}).get("accuracy"),
    }


def train(df: pd.DataFrame, dataset_path: Path, artifacts_dir: Path, processed_path: Path, report: dict) -> dict:
    names = feature_names()

    # Medianas del dataset como imputación por defecto en producción.
    defaults = {"imc": float(df["imc"].median()), "edad": float(df["edad"].median())}

    x_rows = build_matrix(df, names, defaults)
    y = df["categoria"].tolist()

    class_counts = pd.Series(y).value_counts().to_dict()
    min_count = min(class_counts.values())
    imbalance_ratio = max(class_counts.values()) / min_count
    stratify_ok = min_count >= 2

    x_train, x_test, y_train, y_test = train_test_split(
        x_rows,
        y,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=y if stratify_ok else None,
    )

    base = DecisionTreeClassifier(random_state=RANDOM_STATE)
    class_weight = [None]
    if imbalance_ratio > 2:
        # Desbalance pronunciado: se evalúa class_weight="balanced"
        class_weight.append("balanced")
    grid = {**PARAM_GRID, "class_weight": class_weight}

    n_splits = min(3, min(pd.Series(y_train).value_counts().values)) if stratify_ok else 0
    search: DecisionTreeClassifier
    best_params: dict
    if n_splits >= 2:
        search = GridSearchCV(
            base,
            param_grid=grid,
            scoring="f1_weighted",
            cv=StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=RANDOM_STATE),
            n_jobs=-1,
        )
        search.fit(x_train, y_train)
        model = search.best_estimator_
        best_params = dict(search.best_params_)
        cv_score = float(search.best_score_)
    else:
        # Muy pocas muestras por clase: entrenamiento directo sin búsqueda (evita CV inválido).
        best_params = {"criterion": "gini", "max_depth": 4, "min_samples_leaf": 1,
                       "min_samples_split": 2, "ccp_alpha": 0.0, "class_weight": None}
        model = DecisionTreeClassifier(random_state=RANDOM_STATE, **best_params)
        model.fit(x_train, y_train)
        cv_score = None

    y_pred = model.predict(x_test)
    labels = [label for label in LABEL_ORDER if label in set(y) or label in set(y_pred)]
    metrics = {
        "accuracy": float(accuracy_score(y_test, y_pred)),
        "precision_weighted": float(precision_score(y_test, y_pred, average="weighted", zero_division=0)),
        "recall_weighted": float(recall_score(y_test, y_pred, average="weighted", zero_division=0)),
        "f1_weighted": float(f1_score(y_test, y_pred, average="weighted", zero_division=0)),
        "f1_macro": float(f1_score(y_test, y_pred, average="macro", zero_division=0)),
        "confusion_matrix": {
            "labels": labels,
            "matrix": confusion_matrix(y_test, y_pred, labels=labels).tolist(),
        },
        "report": classification_report(y_test, y_pred, zero_division=0, output_dict=True),
        "cv_f1_weighted": cv_score,
    }

    artifacts_dir.mkdir(parents=True, exist_ok=True)
    model_path = artifacts_dir / "modelo_cart.pkl"
    with open(model_path, "wb") as fh:
        pickle.dump(model, fh)

    metadata = {
        "version": datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S"),
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": str(dataset_path),
        "dataset_sha256": _sha256(dataset_path),
        "rows": int(len(df)),
        "feature_names": names,
        "defaults": defaults,
        "params": best_params,
        "class_distribution": {str(k): int(v) for k, v in class_counts.items()},
        "imbalance_ratio": float(imbalance_ratio),
        "class_weight_mode": best_params.get("class_weight"),
        "split": {
            "random_state": RANDOM_STATE,
            "test_size": TEST_SIZE,
            "stratify": stratify_ok,
            "train_rows": len(x_train),
            "test_rows": len(x_test),
        },
        "metrics": metrics,
        "preprocess_report": report,
    }
    with open(artifacts_dir / "metadata.json", "w", encoding="utf-8") as fh:
        json.dump(metadata, fh, ensure_ascii=False, indent=2)

    # --- NUEVO: agregar conteo de productos al metadata ---
    # Los valores se completarán después por _post_train_cache_update asíncrono,
    # pero dejamos un esquema base aquí.
    metadata["product_count_by_category"] = {
        label: 0 for label in LABEL_ORDER
    }

    importances = sorted(
        zip(names, (float(v) for v in model.feature_importances_)),
        key=lambda item: item[1],
        reverse=True,
    )
    summary = {
        "modelo": str(model_path),
        "profundidad": int(model.get_depth()),
        "hojas": int(model.get_n_leaves()),
        "accuracy": metrics["accuracy"],
        "f1_weighted": metrics["f1_weighted"],
        "mejores_parametros": best_params,
        "importancia_top5": importances[:5],
        "metricas_en": str(artifacts_dir / "metadata.json"),
        "dataset_procesado": str(processed_path),
    }
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Entrena el árbol CART de recomendaciones.")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET, help="CSV de entrenamiento (por defecto API/initmodel/dataset.csv)")
    parser.add_argument("--artifacts", type=Path, default=DEFAULT_ARTIFACTS, help="Carpeta de salida del modelo")
    parser.add_argument("--processed", type=Path, default=DEFAULT_PROCESSED, help="Dónde guardar el dataset procesado")
    args = parser.parse_args()

    df, report = run_preprocess(args.dataset, args.processed)
    if len(df) < 10:
        raise SystemExit(f"Dataset demasiado pequeño para entrenar ({len(df)} filas tras preprocesar).")

    summary = train(df, args.dataset, args.artifacts, args.processed, report)
    print("== Entrenamiento CART completado ==")
    for key, value in summary.items():
        print(f"  {key}: {value}")

    print("\nPara que la API use el nuevo modelo basta con reiniciar uvicorn "
          "(los artefactos también se recargan automáticamente al regenerarlos).")
    print("Para actualizar el conteo de productos en Redis, llame a POST /recommendations/retrain")


if __name__ == "__main__":
    main()