import os
import json
import hashlib
import tempfile
from pathlib import Path

import mlflow
import mlflow.sklearn

from sklearn.tree import DecisionTreeClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    classification_report,
    confusion_matrix
)

from API.controllers.modeloML.preprocess import run
from API.controllers.modeloML.features import (
    build_matrix,
    feature_names
)
from API.controllers.modeloML.labels import LABEL_ORDER


RANDOM_STATE = 42
TEST_SIZE = 0.20

DATASET = Path("/app/API/initmodel/dataset.csv")

EXPERIMENT_NAME = "BoliviaFitness_CART"


CONFIGURATIONS = [
    {
        "criterion": "gini",
        "max_depth": 3,
        "min_samples_split": 2,
        "min_samples_leaf": 1
    },
    {
        "criterion": "gini",
        "max_depth": 5,
        "min_samples_split": 2,
        "min_samples_leaf": 1
    },
    {
        "criterion": "entropy",
        "max_depth": 8,
        "min_samples_split": 5,
        "min_samples_leaf": 2
    },
    {
        "criterion": "gini",
        "max_depth": 12,
        "min_samples_split": 10,
        "min_samples_leaf": 2
    },
    {
        "criterion": "entropy",
        "max_depth": None,
        "min_samples_split": 2,
        "min_samples_leaf": 1
    }
]


def dataset_hash(path):

    digest = hashlib.sha256()

    with open(path, "rb") as file:
        for chunk in iter(
            lambda: file.read(65536),
            b""
        ):
            digest.update(chunk)

    return digest.hexdigest()


def main():

    tracking_uri = os.environ["MLFLOW_TRACKING_URI"]

    mlflow.set_tracking_uri(tracking_uri)

    mlflow.set_experiment(EXPERIMENT_NAME)

    print("Iniciando entrenamiento CART")

    # 1. Preprocesar el dataset

    df, report = run(DATASET)

    print(f"Registros procesados: {len(df)}")

    if len(df) < 1000:
        raise ValueError(
            "El dataset debe contener al menos 1000 registros"
        )

    # 2. Construir las caracteristicas

    names = feature_names()

    defaults = {
        "imc": float(df["imc"].median()),
        "edad": float(df["edad"].median())
    }

    X = build_matrix(
        df,
        names,
        defaults
    )

    y = df["categoria"].tolist()

    # 3. Dividir los datos

    X_train, X_test, y_train, y_test = train_test_split(
        X,
        y,
        test_size=TEST_SIZE,
        random_state=RANDOM_STATE,
        stratify=y
    )

    # 4. Entrenar cinco configuraciones

    for index, params in enumerate(
        CONFIGURATIONS,
        start=1
    ):

        print(f"Entrenando CART Run {index}")

        with mlflow.start_run(
            run_name=f"CART_Run_{index}"
        ):

            model = DecisionTreeClassifier(
                random_state=RANDOM_STATE,
                **params
            )

            model.fit(X_train, y_train)

            predictions = model.predict(X_test)

            # 5. Calcular metricas

            metrics = {
                "accuracy": accuracy_score(
                    y_test,
                    predictions
                ),

                "precision_weighted": precision_score(
                    y_test,
                    predictions,
                    average="weighted",
                    zero_division=0
                ),

                "recall_weighted": recall_score(
                    y_test,
                    predictions,
                    average="weighted",
                    zero_division=0
                ),

                "f1_weighted": f1_score(
                    y_test,
                    predictions,
                    average="weighted",
                    zero_division=0
                ),

                "f1_macro": f1_score(
                    y_test,
                    predictions,
                    average="macro",
                    zero_division=0
                )
            }

            # 6. Registrar parametros

            mlflow.log_params(params)

            mlflow.log_param(
                "random_state",
                RANDOM_STATE
            )

            mlflow.log_param(
                "test_size",
                TEST_SIZE
            )

            mlflow.log_param(
                "dataset_rows",
                len(df)
            )

            mlflow.set_tag(
                "dataset_sha256",
                dataset_hash(DATASET)
            )

            # 7. Registrar metricas

            mlflow.log_metrics(metrics)

            # 8. Preparar metadatos

            metadata = {
                "feature_names": names,
                "defaults": defaults,
                "labels": list(LABEL_ORDER),
                "dataset_sha256": dataset_hash(DATASET),
                "random_state": RANDOM_STATE,
                "test_size": TEST_SIZE,
                "metrics": metrics
            }

            # 9. Registrar modelo y artefactos

            with tempfile.TemporaryDirectory() as temp_dir:

                metadata_path = Path(temp_dir) / "model_metadata.json"

                metadata_path.write_text(
                    json.dumps(
                        metadata,
                        indent=2,
                        ensure_ascii=False
                    ),
                    encoding="utf-8"
                )

                mlflow.log_artifact(
                    str(metadata_path),
                    artifact_path="metadata"
                )

                mlflow.sklearn.log_model(
                    sk_model=model,
                    artifact_path="model"
                )

            print(
                f"Run {index}: "
                f"F1={metrics['f1_weighted']:.4f}"
            )

    print("Entrenamiento finalizado")

if __name__ == "__main__":
    main()