import os

import mlflow

from mlflow.tracking import MlflowClient


TRACKING_URI = os.getenv(
    "MLFLOW_TRACKING_URI",
    "http://mlflow:5000"
)

MODEL_NAME = "BoliviaFitness_CART"

ALIAS = "champion"


def main():

    mlflow.set_tracking_uri(TRACKING_URI)

    client = MlflowClient()

    version = client.get_model_version_by_alias(
        MODEL_NAME,
        ALIAS
    )

    print("MODELO REGISTRADO")

    print(f"Nombre: {MODEL_NAME}")

    print(f"Alias: {ALIAS}")

    print(f"Version: {version.version}")

    print(f"Run ID: {version.run_id}")

    model_uri = f"models:/{MODEL_NAME}@{ALIAS}"

    model = mlflow.pyfunc.load_model(
        model_uri
    )

    print("Modelo cargado correctamente")

    print(f"URI: {model_uri}")

    print(f"Tipo: {type(model)}")


if __name__ == "__main__":
    main()