"""
Construcción del vector de features del modelo CART.
"""
from __future__ import annotations

from datetime import date, datetime

import pandas as pd

BINARY_FEATURES: tuple[str, ...] = (
    # Restricciones clínicas
    "hipertension",
    "sensibilidad_cafeina",
    "afeccion_renal",
    "afeccion_hepatica",
    "diabetes",
    "restriccion_azucar",
    # Restricciones dietéticas
    "intolerancia_lactosa",
    "celiaquia",
    "vegano",
    "vegetariano",
)

# 'no_definido' codifica el valor ausente (clientes antiguos o sin dato capturado).
OBJETIVOS: tuple[str, ...] = (
    "hipertrofia",
    "deficit_calorico",
    "rendimiento_energia",
    "recuperacion_muscular_articular",
    "no_definido",
)
SOMATOTIPOS: tuple[str, ...] = ("ectomorfo", "mesomorfo", "endomorfo", "no_definido")
EXPERIENCIAS: tuple[str, ...] = ("principiante", "intermedio", "avanzado", "no_definido")

NOT_DEFINED = "no_definido"

# Imputación para valores ausentes; el entrenamiento guarda sus medianas en
# metadata.json y la API las pasa como `defaults` cuando existen.
DEFAULT_IMC = 25.0
DEFAULT_EDAD = 30.0


def feature_names() -> list[str]:
    """Columnas del modelo en orden fijo: binarias + numéricas + one-hot de categóricas."""
    return (
        list(BINARY_FEATURES)
        + ["imc", "edad"]
        + [f"objetivo={v}" for v in OBJETIVOS]
        + [f"somatotipo={v}" for v in SOMATOTIPOS]
        + [f"nivel_experiencia={v}" for v in EXPERIENCIAS]
    )


FEATURE_NAMES: list[str] = feature_names()


def normalize_enum(value, allowed: tuple[str, ...]) -> str:
    """Normaliza una categórica del perfil; cualquier valor desconocido -> 'no_definido'."""
    if value is None:
        return NOT_DEFINED
    text = str(value).strip().lower()
    return text if text in allowed else NOT_DEFINED


def to_binary(value) -> int:
    """Convierte 0/1, True/False y variantes comunes a entero 0/1."""
    if isinstance(value, str):
        text = value.strip().lower()
        if text in {"1", "true", "si", "sí", "yes"}:
            return 1
        if text in {"0", "false", "no", ""}:
            return 0
        return 0
    return 1 if int(value or 0) else 0


def edad_from_fecha_nacimiento(fecha_nacimiento, today: date | None = None) -> int | None:
    """Edad en años completos a partir de fecha_nacimiento (date, datetime o ISO str)."""
    if fecha_nacimiento is None or fecha_nacimiento == "":
        return None
    if isinstance(fecha_nacimiento, datetime):
        born = fecha_nacimiento.date()
    elif isinstance(fecha_nacimiento, date):
        born = fecha_nacimiento
    else:
        try:
            born = date.fromisoformat(str(fecha_nacimiento)[:10])
        except ValueError:
            return None
    ref = today or date.today()
    years = ref.year - born.year - ((ref.month, ref.day) < (born.month, born.day))
    return years if 0 <= years <= 120 else None


def _one_hot(value: str, allowed: tuple[str, ...]) -> list[float]:
    return [1.0 if value == option else 0.0 for option in allowed]


def build_feature_row(profile: dict, defaults: dict | None = None) -> dict[str, float]:
    """Perfil (dict con nombres de columnas de `clientes`) -> fila de features con nombres."""
    defaults = defaults or {}
    imc = profile.get("imc")
    try:
        imc_val = float(imc) if imc is not None else float(defaults.get("imc", DEFAULT_IMC))
    except (TypeError, ValueError):
        imc_val = float(defaults.get("imc", DEFAULT_IMC))
    if not (0 < imc_val <= 100):
        imc_val = float(defaults.get("imc", DEFAULT_IMC))

    edad = edad_from_fecha_nacimiento(profile.get("fecha_nacimiento"))
    if edad is None:
        try:
            edad_val = float(profile.get("edad") or defaults.get("edad", DEFAULT_EDAD))
        except (TypeError, ValueError):
            edad_val = float(defaults.get("edad", DEFAULT_EDAD))
    else:
        edad_val = float(edad)

    objetivo = normalize_enum(profile.get("objetivo"), OBJETIVOS)
    somatotipo = normalize_enum(profile.get("somatotipo"), SOMATOTIPOS)
    experiencia = normalize_enum(profile.get("nivel_experiencia"), EXPERIENCIAS)

    row: dict[str, float] = {name: float(to_binary(profile.get(name))) for name in BINARY_FEATURES}
    row["imc"] = imc_val
    row["edad"] = edad_val
    for value, option in zip(_one_hot(objetivo, OBJETIVOS), OBJETIVOS):
        row[f"objetivo={option}"] = value
    for value, option in zip(_one_hot(somatotipo, SOMATOTIPOS), SOMATOTIPOS):
        row[f"somatotipo={option}"] = value
    for value, option in zip(_one_hot(experiencia, EXPERIENCIAS), EXPERIENCIAS):
        row[f"nivel_experiencia={option}"] = value
    return row


def build_feature_vector(profile: dict, defaults: dict | None = None, names: list[str] | None = None) -> list[float]:
    """Vector numérico alineado a `names` (por defecto FEATURE_NAMES)."""
    row = build_feature_row(profile, defaults)
    return [float(row.get(name, 0.0)) for name in (names or FEATURE_NAMES)]


def build_matrix(df: pd.DataFrame, names: list[str], defaults: dict | None = None):
    """Construye la matriz de features (X) a partir del DataFrame preprocesado.

    El DataFrame debe tener las columnas canónicas del preprocesamiento:
    - binarias (BINARY_FEATURES): 0/1
    - imc, edad: numéricas
    - objetivo, somatotipo, nivel_experiencia: categóricas ya normalizadas

    Devuelve una lista de listas (filas x features) alineada a `names`.
    """
    import pandas as pd
    rows = []
    for _, row in df.iterrows():
        # Convertir fila del DataFrame a dict de perfil
        profile = row.to_dict()
        rows.append(build_feature_vector(profile, defaults, names))
    return rows
