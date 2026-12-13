"""Etiquetas técnicas de salida del modelo CART.

Se definen UNA sola vez y se comparten entre el entrenamiento (ML/) y la API.
Son categorías técnicas de suplementos; nunca deben contener marcas comerciales.
"""
from __future__ import annotations

LABEL_ORDER: tuple[str, ...] = ("H1", "H2", "H3", "H4")

# `categoria` es el nombre normalizado (sin acentos, minúsculas) que debe tener la
# categoría en la tabla `categorias` de PostgreSQL para que el stock se pueda validar.
LABELS: dict[str, dict[str, str]] = {
    "H1": {
        "nombre": "Proteína aislada de suero",
        "categoria": "proteina aislada de suero",
    },
    "H2": {
        "nombre": "Proteína vegetal + BCAA",
        "categoria": "proteina vegetal + bcaa",
    },
    "H3": {
        "nombre": "Quemador lipotrópico sin estimulantes",
        "categoria": "quemador lipotropico sin estimulantes",
    },
    "H4": {
        "nombre": "Creatina monohidratada + carbohidrato",
        "categoria": "creatina monohidratada + carbohidrato",
    },
}


def label_name(label: str | None) -> str | None:
    """Nombre visible de una etiqueta técnica (o None si es desconocida)."""
    if not label:
        return None
    entry = LABELS.get(label)
    return entry["nombre"] if entry else None


def category_key(label: str) -> str | None:
    """Clave de categoría (normalizada) asociada a una etiqueta técnica."""
    entry = LABELS.get(label)
    return entry["categoria"] if entry else None
