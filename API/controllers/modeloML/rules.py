"""Reglas de negocio previas al modelo (Niveles 1 y 2 de seguridad).

Filtros DETERMINÍSTICOS aplicados ANTES de consultar el árbol CART:

  Nivel 1 — Seguridad clínica   (hipertensión, cafeína, renal, hepática, diabetes/azúcar)
  Nivel 2 — Restricciones dietéticas (lactosa, celiaquía, vegano, vegetariano)
  Nivel 3 — Objetivo físico     (sólo como respaldo si la predicción no está permitida)
  Nivel 4 — Biométricos         (entran al modelo como features, no filtran)

"""
from __future__ import annotations

from .labels import LABEL_ORDER

# Nivel 1: exclusión dura por seguridad clínica -> etiqueta excluida.
CLINICAL_EXCLUSIONS: dict[str, frozenset[str]] = {
    "hipertension": frozenset({"H3"}),
    "sensibilidad_cafeina": frozenset({"H3"}),
    "afeccion_renal": frozenset({"H1", "H2", "H4"}),
    "afeccion_hepatica": frozenset({"H3"}),
    "diabetes": frozenset({"H4"}),
    "restriccion_azucar": frozenset({"H4"}),
}

CLINICAL_RATIONALE: dict[str, str] = {
    "hipertension": "quemadores/lipotrópicos pueden tener efectos presores",
    "sensibilidad_cafeina": "quemadores pueden ocultar estimulantes",
    "afeccion_renal": "alto aporte proteico y creatina no son indicados",
    "afeccion_hepatica": "compuestos lipotrópicos requieren metabolización hepática",
    "diabetes": "mezcla de carbohidrato eleva la carga glucémica",
    "restriccion_azucar": "mezcla de carbohidrato eleva la carga glucémica",
}

# Nivel 2: compatibilidad dietética. 'celiaquia' y 'vegetariano' no excluyen ninguna
# etiqueta técnica (el gluten y el origen animal se evalúan a nivel de producto).
DIET_EXCLUSIONS: dict[str, frozenset[str]] = {
    "intolerancia_lactosa": frozenset({"H1"}),
    "celiaquia": frozenset(),
    "vegano": frozenset({"H1"}),
    "vegetariano": frozenset(),
}

DIET_RATIONALE: dict[str, str] = {
    "intolerancia_lactosa": "H1 proviene de lácteos",
    "celiaquia": "sin exclusión de etiqueta; gluten se valida por producto",
    "vegano": "H1 es de origen animal",
    "vegetariano": "preferencia: priorizar H2 frente a H1",
}

# Nivel 3: etiqueta preferida por objetivo (respaldo cuando la predicción no está permitida).
OBJETIVO_FALLBACK: dict[str, str] = {
    "hipertrofia": "H1",
    "deficit_calorico": "H3",
    "rendimiento_energia": "H4",
    "recuperacion_muscular_articular": "H2",
    "no_definido": "H1",
}

CRITICAL_WARNING = (
    "Restricciones clínicas críticas sin recomendación compatible: "
    "consulta a un profesional antes de suplementar."
)


def evaluate_restrictions(profile: dict) -> dict:
    """Aplica Niveles 1 y 2 sobre el perfil y devuelve el conjunto permitido."""
    applied: list[str] = []
    excluded: set[str] = set()
    excluded_by: dict[str, list[str]] = {}

    def _excluded_by(flag: str, table: dict[str, frozenset[str]], rationale: dict[str, str]) -> None:
        if not int(profile.get(flag) or 0):
            return
        targets = table[flag]
        reason = f"{flag}: excluye {', '.join(sorted(targets))} ({rationale[flag]})"
        applied.append(reason)
        for label in targets:
            excluded.add(label)
            excluded_by.setdefault(label, []).append(flag)

    for flag in CLINICAL_EXCLUSIONS:
        _excluded_by(flag, CLINICAL_EXCLUSIONS, CLINICAL_RATIONALE)
    for flag in DIET_EXCLUSIONS:
        _excluded_by(flag, DIET_EXCLUSIONS, DIET_RATIONALE)

    allowed = tuple(label for label in LABEL_ORDER if label not in excluded)
    warnings: list[str] = []
    if not allowed:
        warnings.append(CRITICAL_WARNING)

    return {
        "allowed": allowed,
        "excluded": excluded,
        "excluded_by": excluded_by,
        "applied": applied,
        "warnings": warnings,
    }


def resolve_category(predicted: str | None, profile: dict, restrictions: dict | None = None) -> dict:
    """Nivel 3: decide la categoría final sin pisar nunca una restricción (Niveles 1-2).

    Orden: predicción CART si está permitida -> preferencia por objetivo -> primera
    etiqueta permitida (orden estable) -> sin recomendación ( conjunto vacío ).
    """
    restrictions = restrictions or evaluate_restrictions(profile)
    allowed: tuple[str, ...] = restrictions["allowed"]

    if not allowed:
        return {
            "categoria": None,
            "fuente": "sin_recomendacion",
            "prediccion_modelo": predicted if predicted in LABEL_ORDER else None,
            "restrictions": restrictions,
        }

    if predicted in allowed:
        fuente = "modelo"
        categoria = predicted
    else:
        objetivo = str(profile.get("objetivo") or "no_definido").strip().lower()
        preferida = OBJETIVO_FALLBACK.get(objetivo, OBJETIVO_FALLBACK["no_definido"])
        if preferida in allowed:
            categoria, fuente = preferida, "fallback_objetivo"
        else:
            categoria, fuente = allowed[0], "fallback_seguridad"

    return {
        "categoria": categoria,
        "fuente": fuente,
        "prediccion_modelo": predicted if predicted in LABEL_ORDER else None,
        "restrictions": restrictions,
    }
