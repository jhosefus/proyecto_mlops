import os
import json
import socket
import logging

from contextlib import asynccontextmanager

import mlflow
import mlflow.pyfunc

from mlflow.tracking import MlflowClient

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

import pandas as pd

from API.controllers.modeloML.features import (
    build_feature_vector,
    feature_names
)

from API.controllers.modeloML.labels import LABEL_ORDER


logging.basicConfig(level=logging.INFO)

logger = logging.getLogger("bolivia_inference")


MLFLOW_TRACKING_URI = os.getenv(
    "MLFLOW_TRACKING_URI",
    "http://mlflow:5000"
)

MODEL_NAME = os.getenv(
    "MODEL_NAME",
    "BoliviaFitness_CART"
)

MODEL_ALIAS = os.getenv(
    "MODEL_ALIAS",
    "champion"
)

MODEL_VERSION = os.getenv(
    "MODEL_VERSION",
    ""
)


state = {
    "model": None,
    "metadata": None,
    "version": None,
    "run_id": None
}


class CustomerProfile(BaseModel):

    hipertension: int = Field(default=0, ge=0, le=1)
    sensibilidad_cafeina: int = Field(default=0, ge=0, le=1)
    afeccion_renal: int = Field(default=0, ge=0, le=1)
    afeccion_hepatica: int = Field(default=0, ge=0, le=1)
    diabetes: int = Field(default=0, ge=0, le=1)
    restriccion_azucar: int = Field(default=0, ge=0, le=1)

    intolerancia_lactosa: int = Field(default=0, ge=0, le=1)
    celiaquia: int = Field(default=0, ge=0, le=1)
    vegano: int = Field(default=0, ge=0, le=1)
    vegetariano: int = Field(default=0, ge=0, le=1)

    objetivo: str = "no_definido"

    imc: float | None = None
    edad: float | None = None

    somatotipo: str = "no_definido"
    nivel_experiencia: str = "no_definido"


def load_registered_model():

    mlflow.set_tracking_uri(
        MLFLOW_TRACKING_URI
    )

    client = MlflowClient()

    if MODEL_VERSION:

        version = client.get_model_version(
            name=MODEL_NAME,
            version=MODEL_VERSION
        )

    else:

        version = client.get_model_version_by_alias(
            name=MODEL_NAME,
            alias=MODEL_ALIAS
        )

    model_uri = (
        f"models:/{MODEL_NAME}/{version.version}"
    )

    logger.info(
        "Cargando modelo: %s",
        model_uri
    )

    model = mlflow.pyfunc.load_model(
        model_uri
    )

    metadata_path = mlflow.artifacts.download_artifacts(
        run_id=version.run_id,
        artifact_path="metadata/model_metadata.json",
        tracking_uri=MLFLOW_TRACKING_URI
    )

    with open(
        metadata_path,
        encoding="utf-8"
    ) as file:

        metadata = json.load(file)

    expected_features = feature_names()

    if metadata["feature_names"] != expected_features:

        raise RuntimeError(
            "Las caracteristicas del modelo no coinciden "
            "con features.py"
        )

    state["model"] = model
    state["metadata"] = metadata
    state["version"] = version.version
    state["run_id"] = version.run_id

    logger.info(
        "Modelo cargado correctamente. Version: %s",
        version.version
    )


@asynccontextmanager
async def lifespan(app: FastAPI):

    load_registered_model()

    yield

    state["model"] = None


app = FastAPI(
    title="Bolivia Fitness CART Inference API",
    version="1.0.0",
    lifespan=lifespan
)


@app.get("/")
def home():

    return {
        "service": "Bolivia Fitness CART",
        "status": "running",
        "pod": socket.gethostname()
    }


@app.get("/health")
def health():

    return {
        "status": "ok",
        "pod": socket.gethostname()
    }


@app.get("/ready")
def ready():

    if state["model"] is None:

        raise HTTPException(
            status_code=503,
            detail="Modelo no disponible"
        )

    return {
        "status": "ready",
        "model_version": state["version"]
    }


@app.get("/model-info")
def model_info():

    return {
        "model_name": MODEL_NAME,
        "model_alias": MODEL_ALIAS,
        "model_version": state["version"],
        "run_id": state["run_id"],
        "pod": socket.gethostname()
    }


@app.post("/predict")
def predict(profile: CustomerProfile):

    if state["model"] is None:

        raise HTTPException(
            status_code=503,
            detail="Modelo no disponible"
        )

    metadata = state["metadata"]

    profile_dict = profile.model_dump()

    vector = build_feature_vector(
        profile_dict,
        metadata["defaults"],
        metadata["feature_names"]
    )

    input_df = pd.DataFrame(
        [vector],
        columns=metadata["feature_names"]
    )

    prediction = state["model"].predict(
        input_df
    )

    predicted_category = str(
        prediction[0]
    )

    if predicted_category not in LABEL_ORDER:

        raise HTTPException(
            status_code=500,
            detail="Categoria predicha no valida"
        )

    return {
        "prediction": predicted_category,
        "model_name": MODEL_NAME,
        "model_version": state["version"],
        "run_id": state["run_id"],
        "pod": socket.gethostname()
    }