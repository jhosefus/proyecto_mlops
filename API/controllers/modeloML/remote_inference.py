import os

import httpx


CART_INFERENCE_URL = os.getenv(
    "CART_INFERENCE_URL",
    "http://host.docker.internal:8002"
)


async def predict_remote(profile: dict):

    url = (
        f"{CART_INFERENCE_URL.rstrip('/')}/predict"
    )

    async with httpx.AsyncClient(
        timeout=10.0
    ) as client:

        response = await client.post(
            url,
            json=profile
        )

        response.raise_for_status()

        result = response.json()

    return {
        "prediction": result.get("prediction"),
        "model_version": result.get("model_version"),
        "run_id": result.get("run_id"),
        "pod": result.get("pod")
    }