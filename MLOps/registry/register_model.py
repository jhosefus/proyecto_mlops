import os
import time
import json

import mlflow

from mlflow.tracking import MlflowClient


TRACKING_URI = os.getenv(
    "MLFLOW_TRACKING_URI",
    "http://mlflow:5000"
)

EXPERIMENT_NAME = "BoliviaFitness_CART"

MODEL_NAME = "BoliviaFitness_CART"

MODEL_ALIAS = "champion"


def main():

    mlflow.set_tracking_uri(TRACKING_URI)

    client = MlflowClient()

    print("Conectando con MLflow...")
    print(f"Servidor: {TRACKING_URI}")

    # 1. Buscar experimento

    experiment = client.get_experiment_by_name(
        EXPERIMENT_NAME
    )

    if experiment is None:
        raise RuntimeError(
            f"No existe el experimento {EXPERIMENT_NAME}"
        )

    # 2. Buscar ejecuciones terminadas

    runs = client.search_runs(
        experiment_ids=[experiment.experiment_id],
        filter_string="attributes.status = 'FINISHED'",
        order_by=["metrics.f1_weighted DESC"],
        max_results=100
    )

    valid_runs = []

    for run in runs:

        if "f1_weighted" not in run.data.metrics:
            continue

        artifacts = client.list_artifacts(
            run.info.run_id
        )

        artifact_names = [
            artifact.path
            for artifact in artifacts
        ]

        if "model" in artifact_names:
            valid_runs.append(run)

    if len(valid_runs) < 2:
        raise RuntimeError(
            "Se necesitan al menos dos runs con modelos registrados"
        )

    # 3. Seleccionar dos mejores ejecuciones

    selected_runs = valid_runs[:2]

    # 4. Crear modelo registrado si no existe

    try:
        client.get_registered_model(MODEL_NAME)

        print("El modelo registrado ya existe")

    except mlflow.exceptions.MlflowException:

        client.create_registered_model(
            MODEL_NAME
        )

        print("Modelo registrado creado")

    registered_versions = []

    # 5. Registrar versiones

    for index, run in enumerate(selected_runs, 1):

        run_id = run.info.run_id

        model_uri = f"runs:/{run_id}/model"

        print(f"Registrando modelo {index}")
        print(f"Run ID: {run_id}")

        model_version = mlflow.register_model(
            model_uri=model_uri,
            name=MODEL_NAME
        )

        registered_versions.append({
            "version": model_version.version,
            "run_id": run_id,
            "f1_weighted": run.data.metrics["f1_weighted"]
        })

        print(
            f"Version registrada: {model_version.version}"
        )

    # 6. Seleccionar champion

    champion = registered_versions[0]

    champion_version = champion["version"]

    client.set_registered_model_alias(
        name=MODEL_NAME,
        alias=MODEL_ALIAS,
        version=champion_version
    )

    # 7. Guardar metadatos en MLflow

    client.set_model_version_tag(
        name=MODEL_NAME,
        version=champion_version,
        key="deployment_status",
        value="champion"
    )

    client.set_model_version_tag(
        name=MODEL_NAME,
        version=champion_version,
        key="selection_metric",
        value="f1_weighted"
    )

    # 8. Mostrar resultados

    print("\nREGISTRO COMPLETADO")

    for item in registered_versions:

        print(
            f"Version: {item['version']} | "
            f"Run: {item['run_id']} | "
            f"F1: {item['f1_weighted']:.4f}"
        )

    print("\nMODELO CHAMPION")

    print(f"Nombre: {MODEL_NAME}")

    print(f"Version: {champion_version}")

    print(f"Run ID: {champion['run_id']}")

    print(
        f"F1 weighted: {champion['f1_weighted']:.4f}"
    )

    print(
        f"URI: models:/{MODEL_NAME}@{MODEL_ALIAS}"
    )


if __name__ == "__main__":
    main()