"""Generador del dataset de entrenamiento (API/initmodel/dataset_ejemplo.csv).

Genera perfiles sintéticos con distribuciones realismistas. NO son datos de pacientes
reales: son perfiles plausibles derivados de (a) rangos antropométricos publicados
(OMS/IDF) y (b) las tablas de seguridad del propio módulo ML.

Invariante de seguridad: una fila NUNCA asigna una etiqueta que `rules.py` excluye
para su perfil. Sin esto el modelo aprendería a recomendar, por ejemplo, proteína
alta a alguien con afección renal, contradiciendo la garantía del sistema. El
generador lo verifica fila por fila antes de escribir.

Uso (desde la raíz del repo):
    API\\venv\\Scripts\\python API\\initmodel\\generar_dataset.py
    API\\venv\\Scripts\\python API\\initmodel\\generar_dataset.py --nuevas 5000
"""
from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

import numpy as np
import pandas as pd

# El módulo se importa por su ruta canónica para reutilizar las tablas de seguridad:
# si el dataset se generase con reglas distintas a las del API, la garantía se rompería.
ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from API.controllers.modeloML import rules  # noqa: E402
from API.controllers.modeloML.labels import LABEL_ORDER  # noqa: E402


PREVALENCIAS = {
    "hipertension": 0.30,          # ~3 de cada 10 adultos
    "diabetes": 0.10,              # ~1 de cada 10
    "restriccion_azucar": 0.12,
    "sensibilidad_cafeina": 0.12,
    "afeccion_renal": 0.03,        #oclusión renal ya diagnosticada
    "afeccion_hepatica": 0.03,
    "intolerancia_lactosa": 0.15,
    "celiaquia": 0.01,
    "vegano": 0.05,
    "vegetariano": 0.12,
}

# Las condiciones se correlacionan entre sí en la realidad: un paciente con
# hipertensión o diabetes tiene más probabilidad de tener restricción de azúcar.
CORRELACIONES = {
    ("hipertension", "restriccion_azucar"): 0.35,
    ("diabetes", "restriccion_azucar"): 0.55,
    ("diabetes", "hipertension"): 0.40,
    ("vegano", "vegetariano"): 0.45,
    ("intolerancia_lactosa", "restriccion_azucar"): 0.15,
    ("afeccion_renal", "hipertension"): 0.50,
    ("afeccion_renal", "diabetes"): 0.40,
    ("afeccion_hepatica", "restriccion_azucar"): 0.20,
}

# Etiqueta técnica preferida por objetivo: es el sesgo real que el modelo debe
# aprender, no el único factor (las restricciones mandan siempre).
OBJETIVO_ETIQUETA = {
    "hipertrofia": ("H1", 0.55, "H2", 0.35, "H4", 0.10),
    "deficit_calorico": ("H3", 0.60, "H2", 0.25, "H1", 0.15),
    "rendimiento_energia": ("H4", 0.55, "H1", 0.25, "H2", 0.20),
    "recuperacion_muscular_articular": ("H2", 0.65, "H1", 0.25, "H3", 0.10),
}

OBJETIVOS = list(OBJETIVO_ETIQUETA)
SOMATOTIPOS = ["ectomorfo", "mesomorfo", "endomorfo"]
EXPERIENCIAS = ["principiante", "intermedio", "avanzado"]

# Rangos de las columnas numéricas. Un valor fuera de rango se considera dato sucio y se
# regenera, para que el CSV entregado sea limpio en vez de delegar en la imputación.
IMC_MIN, IMC_MAX = 16.5, 42.0
EDAD_MIN, EDAD_MAX = 16, 78

# IMC por objetivo (rango con desviación) y por somatotipo.
IMC_POR_OBJETIVO = {
    "hipertrofia": (24.0, 2.4),
    "deficit_calorico": (27.5, 3.5),
    "rendimiento_energia": (23.0, 2.6),
    "recuperacion_muscular_articular": (24.5, 3.0),
}
IMC_POR_SOMATOTIPO = {"ectomorfo": -1.2, "mesomorfo": 0.0, "endomorfo": 2.4}

# Cabeceras tal como aparecen en el CSV (con acentos). Los flags internos del
# perfil son nombres canónicos en snake_case; ver FLAG_A_COLUMNA para el mapeo.
FLAG_A_COLUMNA = {
    "hipertension": "Hipertensión",
    "sensibilidad_cafeina": "Sensibilidad Cafeína",
    "afeccion_renal": "Afección Renal",
    "afeccion_hepatica": "Afección Hepática",
    "diabetes": "Diabetes",
    "restriccion_azucar": "Restricción Azúcar",
    "intolerancia_lactosa": "Intolerancia Lactosa",
    "celiaquia": "Celiaquía",
    "vegano": "Vegano",
    "vegetariano": "Vegetariano",
}
COLUMNAS = [
    *FLAG_A_COLUMNA.values(), "Objetivo", "IMC", "Edad", "Somatotipo",
    "Nivel de Experiencia", "Categoria",
]
OBJETIVO_TXT = {
    "hipertrofia": "Hipertrofia",
    "deficit_calorico": "Déficit calórico",
    "rendimiento_energia": "Rendimiento / Energía",
    "recuperacion_muscular_articular": "Recuperación muscular y articular",
}
SOMATOTIPO_TXT = {"ectomorfo": "Ectomorfo", "mesomorfo": "Mesomorfo", "endomorfo": "Endomorfo"}
EXPERIENCIA_TXT = {"principiante": "Principiante", "intermedio": "Intermedio", "avanzado": "Avanzado"}


def permitted(perfil: dict) -> set[str]:
    """Etiquetas que las reglas de seguridad permiten para este perfil."""
    return set(rules.evaluate_restrictions(perfil)["allowed"])


def generar_perfil(rng: np.random.Generator) -> dict:
    flags: dict[str, int] = {}
    for condicion, base in PREVALENCIAS.items():
        prob = base
        for (otra, b), rho in CORRELACIONES.items():
            if condicion == b and flags.get(otra):
                prob = min(0.85, prob + rho)
        flags[condicion] = int(rng.random() < prob)

    # coherencia dietética: no se puede ser vegano y no vegetariano a la vez.
    if flags["vegano"]:
        flags["vegetariano"] = 1

    objetivo = str(rng.choice(OBJETIVOS, p=[0.34, 0.30, 0.20, 0.16]))
    somatotipo = str(rng.choice(SOMATOTIPOS, p=[0.30, 0.45, 0.25]))

    media, sigma = IMC_POR_OBJETIVO[objetivo]
    imc = float(np.clip(rng.normal(media, sigma) + IMC_POR_SOMATOTIPO[somatotipo], IMC_MIN, IMC_MAX))

    # La edad sube ligeramente con el objetivo de rendimiento y con el nivel.
    base_edad = rng.normal(33, 11)
    if objetivo == "rendimiento_energia":
        base_edad += 3
    if objetivo == "hipertrofia":
        base_edad -= 2
    # Las condiciones clínicas se concentran en edades mayores.
    if flags["hipertension"] or flags["diabetes"] or flags["afeccion_renal"]:
        base_edad += 8
    edad = int(np.clip(round(base_edad), EDAD_MIN, EDAD_MAX))

    nivel = str(rng.choice(EXPERIENCIAS, p=[0.42, 0.38, 0.20]))
    if edad < 22:
        nivel = "principiante"

    return {**flags, "objetivo": objetivo, "imc": round(imc, 1), "edad": edad,
            "somatotipo": somatotipo, "nivel_experiencia": nivel}


def elegir_etiqueta(rng: np.random.Generator, perfil: dict) -> str | None:
    """Elige la etiqueta respetando siempre las exclusiones de seguridad."""
    objetivo = perfil["objetivo"]
    permitidas = permitted(perfil)
    if not permitidas:
        return None

    # Preferencia por objetivo, renormalizada sobre lo permitido.
    pesos, etiquetas = [], []
    for i in range(0, len(OBJETIVO_ETIQUETA[objetivo]), 3):
        etiq, peso = OBJETIVO_ETIQUETA[objetivo][i], OBJETIVO_ETIQUETA[objetivo][i + 1]
        if etiq in permitidas:
            etiquetas.append(etiq)
            pesos.append(peso)
    if not etiquetas:
        # El objetivo no ofrece nada permitido: se reparte entre lo que sí es seguro.
        etiquetas = sorted(permitidas)
        pesos = [1.0] * len(etiquetas)

    # El vegetariano prefiere H2 frente a H1 (preferencia, no exclusión).
    if perfil.get("vegetariano") or perfil.get("vegano"):
        for i, etiq in enumerate(etiquetas):
            if etiq == "H2":
                pesos[i] *= 2.5

    total = sum(pesos)
    return str(rng.choice(etiquetas, p=[p / total for p in pesos]))


def generar(n: int, seed: int = 20260930) -> tuple[pd.DataFrame, int, int, int]:
    """Genera n perfiles sintéticos -> (dataset, generadas, duplicadas, descartadas).

    Se puede pedir más de n filas: el bucle sigue hasta tener n perfiles únicos, porque
    descartar duplicados es parte del objetivo (el preprocesador los eliminaría igual).
    """
    rng = np.random.default_rng(seed)
    filas, descartadas = [], 0

    intentos = 0
    while len(filas) < n and intentos < n * 50:
        intentos += 1
        perfil = generar_perfil(rng)
        etiqueta = elegir_etiqueta(rng, perfil)
        if etiqueta is None:
            # Perfil sin ninguna etiqueta segura: no entra al dataset.
            descartadas += 1
            continue
        filas.append({**perfil, "categoria": etiqueta})

    generadas = len(filas)
    df = pd.DataFrame(filas)

    # Duplicados exactos: el preprocesador los eliminaría, así que se evitan aquí.
    df = df.drop_duplicates()
    return df, generadas, generadas - len(df), descartadas


def verificar(df: pd.DataFrame) -> list[str]:
    """Comprueba el invariante de seguridad fila por fila. Devuelve los fallos."""
    fallos = []
    for i, row in df.iterrows():
        perfil = {c: int(row[c]) for c in rules.CLINICAL_EXCLUSIONS} | {
            c: int(row[c]) for c in rules.DIET_EXCLUSIONS
        }
        rep = rules.evaluate_restrictions(perfil)
        if row["categoria"] not in rep["allowed"]:
            fallos.append(f"fila {i}: {row['categoria']} no permitida -> {perfil}")
    return fallos


def formatear(df: pd.DataFrame) -> pd.DataFrame:
    """Pasa a las convenciones del CSV: Sí/No, texto con acentos, tipos estables."""
    if df.empty:
        # Sin filas no hay columnas que renombrar: se devuelve un frame con el esquema
        # completo para que pd.concat nopierda el orden de columnas.
        return pd.DataFrame({c: pd.Series(dtype="object") for c in COLUMNAS})
    out = pd.DataFrame(index=df.index)
    for flag, columna in FLAG_A_COLUMNA.items():
        out[columna] = df[flag].map(lambda v: "Sí" if v else "No")
    out["Objetivo"] = df["objetivo"].map(OBJETIVO_TXT)
    # IMC con un decimal y Edad como entero: evita que pandas escriba 24.0 / 30.0 y que
    # el archivo cambie de forma según la versión.
    out["IMC"] = df["imc"].astype(float).round(1)
    out["Edad"] = df["edad"].astype(int)
    out["Somatotipo"] = df["somatotipo"].map(SOMATOTIPO_TXT)
    out["Nivel de Experiencia"] = df["nivel_experiencia"].map(EXPERIENCIA_TXT)
    out["Categoria"] = df["categoria"]
    return out[COLUMNAS]


def normalizar_legado(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """Lleva un CSV previo al esquema canónico: sin nulos, sin filas sucias.

    El dataset de ejemplo original tenía 13 filas incompletas (objetivo, IMC o edad
    vacíos) y valores fuera de rango. Aquí se reparan de forma determinista para que el
    archivo entregado sea válido, en vez de confiar en la imputación del preprocesador.
    """
    df = df.copy()
    df.columns = [str(c).strip() for c in df.columns]
    # Cabecera con acentos -> nombres canónicos que usa el resto del generador.
    inverso = {v: k for k, v in FLAG_A_COLUMNA.items()}
    inverso.update({
        "Objetivo": "objetivo", "IMC": "imc", "Edad": "edad",
        "Somatotipo": "somatotipo", "Nivel de Experiencia": "nivel_experiencia",
        "Categoria": "categoria",
    })
    df = df.rename(columns={c: inverso.get(c, c) for c in df.columns})

    faltan = [c for c in (*inverso.values(), "categoria") if c not in df.columns]
    if faltan:
        raise SystemExit(f"El CSV previo no tiene estas columnas: {faltan}")

    reparados = {"objetivo": 0, "imc": 0, "edad": 0, "categoria": 0, "descartadas": 0}

    def _binario(v) -> int:
        if pd.isna(v):
            return 0
        return int(str(v).strip().lower() in {"1", "true", "si", "sí", "yes", "y"})

    for flag in FLAG_A_COLUMNA:
        df[flag] = df[flag].map(_binario).astype(int)

    # Objetivo: se recupera del texto; si falta, se infiere del perfil (no aleatorio,
    # para que el dataset siga siendo reproducible fila a fila).
    def _objetivo(v, perfil) -> str:
        if pd.notna(v):
            clave = str(v).strip().lower().replace("é", "e").replace("í", "i").replace("ó", "o")
            clave = "_".join(clave.replace("/", " ").replace("-", " ").split())
            for canonico, texto in OBJETIVO_TXT.items():
                if clave.replace("_", "") == texto.replace(" ", "").replace("/", "").lower() \
                        .replace("é", "e").replace("í", "i").replace("ó", "o").replace("_", ""):
                    return canonico
            for alias, canonico in {
                "deficit": "deficit_calorico", "deficit_calorico": "deficit_calorico",
                "rendimiento": "rendimiento_energia", "rendimiento_energia": "rendimiento_energia",
                "recuperacion": "recuperacion_muscular_articular",
                "recuperacion_muscular_articular": "recuperacion_muscular_articular",
                "hipertrofia": "hipertrofia",
            }.items():
                if clave == alias:
                    return canonico
        reparados["objetivo"] += 1
        return _objetivo_inferido(perfil)

    def _objetivo_inferido(perfil) -> str:
        """El objetivo más probable según lo que el perfil permite y sus hábitos."""
        if int(perfil.get("hipertension", 0)) or int(perfil.get("sensibilidad_cafeina", 0)):
            return "rendimiento_energia" if perfil.get("edad", 30) < 40 else "recuperacion_muscular_articular"
        if int(perfil.get("vegano", 0)) or int(perfil.get("vegetariano", 0)):
            return "hipertrofia" if perfil.get("imc", 25) < 25 else "rendimiento_energia"
        imc = float(perfil.get("imc") or 25.0)
        if imc >= 28:
            return "deficit_calorico"
        return "hipertrofia"

    # Orden importa: objetivo antes que IMC, porque su inferencia puede leer el IMC.
    def _imc(v, objetivo) -> float:
        if pd.notna(v) and IMC_MIN <= float(v) <= IMC_MAX:
            return round(float(v), 1)
        reparados["imc"] += 1
        media, sigma = IMC_POR_OBJETIVO[objetivo]
        return round(float(np.clip(media, IMC_MIN, IMC_MAX)), 1)

    def _edad(v, objetivo, imc) -> int:
        if pd.notna(v) and EDAD_MIN <= float(v) <= EDAD_MAX:
            return int(float(v))
        reparados["edad"] += 1
        base = 35.0 if objetivo == "rendimiento_energia" else 30.0
        return int(np.clip(round(base + (imc - 24) * 0.8), EDAD_MIN, EDAD_MAX))

    def _enum(v, permitidos, defecto) -> str:
        if pd.notna(v):
            clave = str(v).strip().lower().replace("é", "e").replace("í", "i")
            clave = "_".join(clave.split())
            if clave in permitidos:
                return clave
            alias = {"ectomorfo": "ectomorfo", "mesomorfo": "mesomorfo", "endomorfo": "endomorfo",
                     "principiante": "principiante", "intermedio": "intermedio", "avanzado": "avanzado"}
            if clave in alias:
                return alias[clave]
        return defecto

    def _categoria(v, perfil) -> str:
        if pd.notna(v):
            etiq = str(v).strip().upper()
            if etiq in LABEL_ORDER:
                return etiq
        reparados["categoria"] += 1
        # Sin etiqueta válida: se toma la del objetivo si la seguridad la permite, y si no
        # la primera permitida. Nunca se inventa una etiqueta que rules.py excluya.
        permitidas = permitted(perfil)
        preferida = rules.OBJETIVO_FALLBACK.get(perfil["objetivo"], "H1")
        if preferida in permitidas:
            return preferida
        return sorted(permitidas)[0] if permitidas else preferida

    registros = []
    for _, fila in df.iterrows():
        perfil_base = {flag: int(fila[flag]) for flag in FLAG_A_COLUMNA}
        objetivo = _objetivo(fila["objetivo"], {**perfil_base, "imc": fila.get("imc"), "edad": fila.get("edad")})
        imc = _imc(fila["imc"], objetivo)
        edad = _edad(fila["edad"], objetivo, imc)
        registros.append({
            **perfil_base,
            "objetivo": objetivo,
            "imc": imc,
            "edad": edad,
            "somatotipo": _enum(fila["somatotipo"], SOMATOTIPOS, "mesomorfo"),
            "nivel_experiencia": _enum(fila["nivel_experiencia"], EXPERIENCIAS, "intermedio"),
            "categoria": _categoria(fila["categoria"], {**perfil_base, "objetivo": objetivo, "imc": imc, "edad": edad}),
        })

    limpio = pd.DataFrame(registros)
    antes = len(limpio)
    limpio = limpio.drop_duplicates()
    reparados["descartadas"] = antes - len(limpio)
    return limpio, reparados


def escribir_csv(df: pd.DataFrame, destino: Path) -> None:
    """Escribe UTF-8 sin BOM, con saltos LF y sin comillas donde no hacen falta.

    El formato queda fijo para que el archivo sea idéntico byte a byte con la misma
    semilla, sin depender de la versión de pandas ni del sistema operativo (Windows
    escribiría CRLF por defecto).
    """
    destino.parent.mkdir(parents=True, exist_ok=True)
    texto = df.to_csv(index=False, lineterminator="\n", quoting=csv.QUOTE_MINIMAL)
    # utf-8 (no utf-8-sig) a propósito: el preprocesador lee con utf-8-sig, que acepta
    # ambos, pero un BOM rompería cualquier herramienta que compare cabeceras.
    with open(destino, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(texto)


def main() -> None:
    parser = argparse.ArgumentParser(description="Genera el dataset de entrenamiento del modelo CART.")
    parser.add_argument("--nuevas", type=int, default=5000, help="Filas sintéticas a generar.")
    parser.add_argument("--salida", type=Path, default=Path(__file__).resolve().parent / "dataset_ejemplo.csv")
    parser.add_argument("--seed", type=int, default=20260930)
    parser.add_argument("--conservar-original", action="store_true",
                        help="Añade las filas al CSV existente en vez de reemplazarlo.")
    args = parser.parse_args()

    nuevas, generadas, duplicadas, descartadas = generar(args.nuevas, args.seed)

    # El dataset alimenta las recomendaciones: si una fila violara las exclusiones de
    # rules.py, el modelo aprendería justo lo contrario de lo que el sistema garantiza.
    fallos = verificar(nuevas)
    if fallos:
        print("ABORTADO: se generaron filas que violan las reglas de seguridad:")
        for f in fallos[:10]:
            print(f"  {f}")
        raise SystemExit(1)

    # El CSV previo (si se conserva) se normaliza antes de mezclarlo: así el archivo
    # final queda sin nulos ni valores fuera de rango, y no depende de la imputación.
    previas = pd.DataFrame()
    reparos: dict = {}
    if args.conservar_original and args.salida.is_file():
        previo = pd.read_csv(args.salida, encoding="utf-8-sig")
        previas, reparos = normalizar_legado(previo)

    salida = pd.concat([formatear(previas), formatear(nuevas)], ignore_index=True)
    salida = salida[COLUMNAS].drop_duplicates()

    # El invariante se comprueba sobre el archivo final, no sólo sobre lo generado.
    fallos = verificar(pd.concat([previas, nuevas], ignore_index=True)) if len(previas) else verificar(nuevas)
    if fallos:
        print("ABORTADO: hay filas que violan las reglas de seguridad:")
        for f in fallos[:10]:
            print(f"  {f}")
        raise SystemExit(1)

    escribir_csv(salida, args.salida)

    print(f"Dataset escrito en {args.salida}")
    print(f"  filas nuevas generadas : {len(nuevas)}")
    if len(previas):
        print(f"  filas del CSV previo     : {len(previas)}")
        if reparos:
            print("  repairing legacy CSV (vacíos / out-of-range):")
            for campo, n in reparos.items():
                if n:
                    print(f"    {campo:12} {n}")
    print(f"  duplicadas evitadas     : {duplicadas}")
    print(f"  sin etiqueta segura     : {descartadas}")
    print(f"  filas totales           : {len(salida)}")
    print(f"  nulos restantes         : {int(salida.isna().sum().sum())}")
    print("\nDistribución por categoría:")
    for cat, n in salida["Categoria"].value_counts().sort_index().items():
        print(f"  {cat}: {n} ({n / len(salida):.1%})")
    print("\nRestricciones clínicas (número de perfiles que las declaran):")
    for col in list(FLAG_A_COLUMNA.values()):
        n = int((salida[col] == "Sí").sum())
        print(f"  {col:24} {n:5} ({n / len(salida):5.1%})")
    print("\nCruce objetivo x categoría:")
    print(pd.crosstab(salida["Objetivo"], salida["Categoria"]).to_string())
    print("\nVerificación de seguridad: OK (0 filas violan rules.py)")


if __name__ == "__main__":
    main()
