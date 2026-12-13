"""Limpieza y preprocesamiento del dataset de entrenamiento del árbol CART.

Pipeline:
  cargar -> inspeccionar/normalizar nombres de columnas -> detectar nulos ->
  eliminar duplicados -> normalizar categóricas -> binarias a 0/1 ->
  validar rangos de edad e IMC -> imputar faltantes -> separar X e y ->
  guardar dataset procesado (reproducibilidad).
"""
from __future__ import annotations

import argparse
import sys
import unicodedata
from pathlib import Path

import pandas as pd

# Asegurar raíz en sys.path
ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from API.controllers.modeloML.features import (  # noqa: E402
    BINARY_FEATURES,
    EXPERIENCIAS,
    NOT_DEFINED,
    OBJETIVOS,
    SOMATOTIPOS,
)
from API.controllers.modeloML.labels import LABEL_ORDER  # noqa: E402

# Columna objetivo (y) y sus alias aceptados.
LABEL_COLUMN = "categoria"
LABEL_ALIASES = {"categoria", "etiqueta", "label", "y", "categoria_tecnica", "objetivo_y"}

# Alias -> nombre canónico de columnas de entrada.
COLUMN_ALIASES = {
    "objetivo_fisico": "objetivo",
    "objetivo_entrenamiento": "objetivo",
    "nivel_experiencia": "nivel_experiencia",
    "nivel_de_experiencia": "nivel_experiencia",
    "experiencia": "nivel_experiencia",
    "peso_imc": "imc",
    "age": "edad",
}

# Sinónimos de categóricas tras normalizar (sin acentos, minúsculas, snake_case).
ENUM_SYNONYMS = {
    "deficit": "deficit_calorico",
    "deficit_calorico": "deficit_calorico",
    "perder_grasa": "deficit_calorico",
    "energia": "rendimiento_energia",
    "rendimiento": "rendimiento_energia",
    "rendimiento_energia": "rendimiento_energia",
    "recuperacion": "recuperacion_muscular_articular",
    "recuperacion_muscular": "recuperacion_muscular_articular",
    "recuperacion_muscular_articular": "recuperacion_muscular_articular",
    "hipertrofia": "hipertrofia",
    "mesomorfo": "mesomorfo",
    "ectomorfo": "ectomorfo",
    "endomorfo": "endomorfo",
    "principiante": "principiante",
    "intermedio": "intermedio",
    "avanzado": "avanzado",
}


def _slug(text: str) -> str:
    stripped = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode("ascii")
    return "_".join(stripped.strip().lower().replace("-", " ").split())


def normalize_column_names(df: pd.DataFrame) -> pd.DataFrame:
    """Nombres de columnas a snake_case sin acentos + alias conocidos."""
    renamed = {}
    for col in df.columns:
        key = _slug(col)
        renamed[col] = COLUMN_ALIASES.get(key, key)
    return df.rename(columns=renamed)


def _to_binary(value) -> float:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return 0.0
    if isinstance(value, str):
        text = value.strip().lower()
        if text in {"1", "true", "si", "sí", "yes", "y", "x"}:
            return 1.0
        if text in {"0", "false", "no", "n", ""}:
            return 0.0
        return 1.0 if text not in {"0", "false", "no"} and text not in {"", "nan"} else 0.0
    try:
        return 1.0 if float(value) >= 1 else 0.0
    except (TypeError, ValueError):
        return 0.0


def _to_enum(value, allowed: tuple[str, ...]) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return NOT_DEFINED
    key = _slug(value)
    if key in allowed:
        return key
    mapped = ENUM_SYNONYMS.get(key)
    if mapped in allowed:
        return mapped
    return NOT_DEFINED


def _to_number(value) -> float:
    try:
        if isinstance(value, str):
            value = value.replace(",", ".").strip()
        return float(value)
    except (TypeError, ValueError):
        return float("nan")


def load_dataset(path: Path) -> pd.DataFrame:
    if not path.exists():
        raise SystemExit(
            f"No existe el dataset: {path}\n"
            "Coloca el CSV de entrenamiento en API/initmodel/dataset.csv "
            "o pásalo con --dataset."
        )
    return pd.read_csv(path, encoding="utf-8-sig")


def preprocess(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Limpia y normaliza el dataset. -> (dataset limpio, reporte de cambios)."""
    report: dict = {"columnas_origen": list(df.columns), "nulos_por_columna": {}}

    df = normalize_column_names(df)
    report["columnas_normalizadas"] = list(df.columns)

    # Columna objetivo requerida.
    label_cols = [c for c in df.columns if c in LABEL_ALIASES]
    if not label_cols:
        raise SystemExit(f"Falta la columna objetivo. Se esperaba una de: {sorted(LABEL_ALIASES)}")
    label_col = label_cols[0]
    if label_col != LABEL_COLUMN:
        df = df.rename(columns={label_col: LABEL_COLUMN})

    # Detección de nulos antes de tocar nada.
    report["nulos_por_columna"] = {k: int(v) for k, v in df.isna().sum().items() if v}
    filas_antes = len(df)

    # 1) Duplicados (mismo perfil + misma etiqueta).
    df = df.drop_duplicates()
    report["duplicados_eliminados"] = filas_antes - len(df)

    # 2) Etiquetas válidas (categorías técnicas H1..H4, mayúsculas).
    df[LABEL_COLUMN] = df[LABEL_COLUMN].astype(str).str.strip().str.upper()
    etiquetas_invalidas = int((~df[LABEL_COLUMN].isin(LABEL_ORDER)).sum())
    df = df[df[LABEL_COLUMN].isin(LABEL_ORDER)]
    report["etiquetas_invalidas_descartadas"] = etiquetas_invalidas

    # 3) Binarias -> 0/1 (los nulos cuentan como 0 = sin restricción declarada).
    for col in BINARY_FEATURES:
        if col not in df.columns:
            df[col] = 0.0
        df[col] = df[col].map(_to_binary).astype(int)

    # 4) Categóricas normalizadas (nulos/valores desconocidos -> 'no_definido').
    for col, allowed in (("objetivo", OBJETIVOS), ("somatotipo", SOMATOTIPOS), ("nivel_experiencia", EXPERIENCIAS)):
        if col not in df.columns:
            df[col] = NOT_DEFINED
        df[col] = df[col].map(lambda v, a=allowed: _to_enum(v, a))

    # 5) Rangos: IMC (0,100] y edad 0..120; fuera de rango -> NaN -> imputación.
    if "imc" not in df.columns:
        df["imc"] = float("nan")
    if "edad" not in df.columns:
        df["edad"] = float("nan")
    df["imc"] = df["imc"].map(_to_number)
    df["edad"] = df["edad"].map(_to_number)
    rangos_invalidos = int((~df["imc"].between(0.1, 100, inclusive="right")).sum() + (~df["edad"].between(0, 120)).sum())
    df.loc[~df["imc"].between(0.1, 100, inclusive="right"), "imc"] = float("nan")
    df.loc[~df["edad"].between(0, 120), "edad"] = float("nan")
    report["rangos_invalidos_corregidos"] = rangos_invalidos

    # 6) Imputación de faltantes: medianas para numéricos, constantes seguras para el resto.
    report["imputacion"] = {}
    for col in ("imc", "edad"):
        if df[col].isna().any():
            mediana = float(df[col].median()) if df[col].notna().any() else (25.0 if col == "imc" else 30.0)
            report["imputacion"][col] = mediana
            df[col] = df[col].fillna(mediana)

    df = df.sort_values(LABEL_COLUMN).reset_index(drop=True)
    report["filas_antes"] = filas_antes
    report["filas_despues"] = len(df)
    report["distribucion_clases"] = {k: int(v) for k, v in df[LABEL_COLUMN].value_counts().items()}
    return df, report


def split_xy(df: pd.DataFrame):
    """Separación de variables de entrada X y etiqueta y (nombres canónicos)."""
    columnas_x = list(BINARY_FEATURES) + ["imc", "edad", "objetivo", "somatotipo", "nivel_experiencia"]
    faltantes = [c for c in columnas_x if c not in df.columns]
    if faltantes:
        raise SystemExit(f"Faltan columnas de entrada tras el preprocesamiento: {faltantes}")
    return df[columnas_x].copy(), df[LABEL_COLUMN].copy()


def run(dataset_path: Path, output_path: Path | None = None) -> tuple[pd.DataFrame, dict]:
    df, report = preprocess(load_dataset(dataset_path))
    x, y = split_xy(df)
    report["features_entrada"] = list(x.columns)
    report["dataset_origen"] = str(dataset_path)
    if output_path:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        df.to_csv(output_path, index=False, encoding="utf-8")
        report["dataset_procesado"] = str(output_path)
    return df, report


def main() -> None:
    parser = argparse.ArgumentParser(description="Preprocesa el dataset de entrenamiento CART.")
    parser.add_argument("--dataset", type=Path, default=ROOT / "API" / "initmodel" / "dataset.csv")
    parser.add_argument("--output", type=Path, default=ROOT / "API" / "controllers" / "modeloML" / "processed" / "dataset_procesado.csv")
    args = parser.parse_args()

    _, report = run(args.dataset, args.output)
    print("== Reporte de preprocesamiento ==")
    for key, value in report.items():
        print(f"  {key}: {value}")


if __name__ == "__main__":
    main()
