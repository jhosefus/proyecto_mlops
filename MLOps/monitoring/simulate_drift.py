import os
import json

from pathlib import Path

import numpy as np
import pandas as pd

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt

import mlflow
import mlflow.pyfunc

from mlflow.tracking import MlflowClient

from sklearn.model_selection import train_test_split
from sklearn.metrics import f1_score

from API.controllers.modeloML.preprocess import run

from API.controllers.modeloML.features import (
    build_matrix,
    feature_names
)

from MLOps.monitoring.concept_drift import (
    evaluate_batches
)


RANDOM_STATE = 42

TEST_SIZE = 0.20

DATASET = Path(
    "/app/API/initmodel/dataset.csv"
)

OUTPUT = Path(
    "/app/Evidencias/Drift"
)

MODEL_NAME = "BoliviaFitness_CART"

MODEL_ALIAS = "champion"

TRACKING_URI = os.getenv(
    "MLFLOW_TRACKING_URI",
    "http://mlflow:5000"
)


def main():

    OUTPUT.mkdir(
        parents=True,
        exist_ok=True
    )

    print("Conectando con MLflow")

    mlflow.set_tracking_uri(
        TRACKING_URI
    )

    client = MlflowClient()

    version = client.get_model_version_by_alias(
        MODEL_NAME,
        MODEL_ALIAS
    )

    print(
        f"Version del modelo: {version.version}"
    )

    print(
        f"Run ID: {version.run_id}"
    )

    model_uri = (
        f"models:/{MODEL_NAME}/{version.version}"
    )

    model = mlflow.pyfunc.load_model(
        model_uri
    )

    print("Modelo cargado correctamente")

    # 1. Cargar dataset

    df, report = run(DATASET)

    print(
        f"Registros procesados: {len(df)}"
    )

    # 2. Recuperar metadatos

    metadata_path = mlflow.artifacts.download_artifacts(
        run_id=version.run_id,
        artifact_path="metadata/model_metadata.json",
        tracking_uri=TRACKING_URI
    )

    with open(
        metadata_path,
        encoding="utf-8"
    ) as file:

        metadata = json.load(file)

    names = feature_names()

    if metadata["feature_names"] != names:

        raise RuntimeError(
            "Las caracteristicas no coinciden"
        )

    defaults = metadata["defaults"]

    # 3. Construir matriz

    X = pd.DataFrame(
        build_matrix(
            df,
            names,
            defaults
        ),
        columns=names
    )

    y = df["categoria"].reset_index(
        drop=True
    )

    # 4. Reproducir division

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=y
    )

    X_test = X_test.reset_index(
        drop=True
    )

    y_test = y_test.reset_index(
        drop=True
    )

    # 5. Calcular baseline

    baseline_predictions = model.predict(
        X_test
    )

    baseline_f1 = f1_score(
        y_test,
        baseline_predictions,
        average="weighted",
        zero_division=0
    )

    print(
        f"F1 baseline: {baseline_f1:.4f}"
    )

    # 6. Crear lotes con concept drift

    rng = np.random.default_rng(
        RANDOM_STATE
    )

    drift_levels = [
        0.00,
        0.00,
        0.00,
        0.10,
        0.20,
        0.35,
        0.50,
        0.70
    ]

    batches = []

    for drift_level in drift_levels:

        y_batch = y_test.copy()

        affected = rng.choice(
            len(y_batch),
            size=int(
                len(y_batch) * drift_level
            ),
            replace=False
        )

        for index in affected:

            current_label = y_batch.iloc[index]

            alternatives = [
                label
                for label in ["H1", "H2", "H3", "H4"]
                if label != current_label
            ]

            y_batch.iloc[index] = rng.choice(
                alternatives
            )

        batches.append({
            "X": X_test.copy(),
            "y": y_batch
        })

    # 7. Evaluar lotes

    results = evaluate_batches(
        model=model,
        batches=batches,
        baseline_f1=baseline_f1,
        threshold_drop=0.10,
        consecutive_required=3
    )

    results["drift_level"] = drift_levels

    results["model_version"] = version.version

    results["run_id"] = version.run_id

    # 8. Guardar resultados

    csv_path = OUTPUT / "concept_drift_results.csv"

    results.to_csv(
        csv_path,
        index=False
    )

    # 9. Generar grafica

    plt.figure(
        figsize=(11, 6)
    )

    plt.plot(
        results["batch"],
        results["f1_weighted"],
        marker="o",
        linewidth=2,
        label="F1 weighted"
    )

    plt.axhline(
        baseline_f1,
        linestyle="--",
        label="Baseline"
    )

    plt.axhline(
        baseline_f1 * 0.90,
        color="red",
        linestyle=":",
        label="Umbral de alerta"
    )

    alert_rows = results[
        results["retraining_alert"]
    ]

    if not alert_rows.empty:

        plt.scatter(
            alert_rows["batch"],
            alert_rows["f1_weighted"],
            color="red",
            s=100,
            label="Alerta de reentrenamiento"
        )

    plt.xlabel(
        "Lote de evaluacion"
    )

    plt.ylabel(
        "F1 weighted"
    )

    plt.title(
        "Bolivia Fitness - Simulacion de Concept Drift"
    )

    plt.xticks(
        results["batch"]
    )

    plt.legend()

    plt.grid(True)

    plt.tight_layout()

    image_path = OUTPUT / "concept_drift.png"

    plt.savefig(
        image_path,
        dpi=150
    )

    plt.close()

    print("\nRESULTADOS")

    print(
        results.to_string(index=False)
    )

    print(
        f"\nGrafica generada: {image_path}"
    )

    print(
        f"CSV generado: {csv_path}"
    )


if __name__ == "__main__":
    main()