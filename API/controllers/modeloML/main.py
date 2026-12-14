"""Recomendaciones: perfil en PostgreSQL -> reglas de seguridad -> CART -> stock."""
import json
import hashlib
import hmac
import time
from datetime import datetime, timezone

from fastapi import HTTPException

from ...config.cache import (
    get_recommendation_feedback,
    get_dismissed_recommendations,
    get_knowledge_sample,
    invalidate_pattern,
    push_knowledge,
    push_runtime_observation,
    set_recommendation_feedback,
    delete_recommendation_feedback,
    dismiss_recommendation,
)
from ...config.db import fetch_all, fetch_row
from . import cart, rules, stock
from .remote_inference import predict_remote
from . import train_cart  # nuevo: para _post_train_cache_update
from ...config.settings import settings
from .labels import label_name, LABEL_ORDER  # agregado: LABEL_ORDER


async def top_products(app, limit: int = 5):
    key = f"ml:recommendations:top:{limit}"
    cached = await app.state.redis.get(key)
    if cached:
        return json.loads(cached)

    rows = await fetch_all(
        app,
        f"""
        SELECT
            p.id_producto,
            p.nombre,
            COALESCE(AVG(r.calificacion), 0)::float AS avg_rating,
            COALESCE(SUM(d.cantidad), 0) AS demand
        FROM productos p
        LEFT JOIN resenas_comentarios r USING (id_producto)
        LEFT JOIN lotes l USING (id_producto)
        LEFT JOIN detalle_ventas d ON d.id_lote = l.id_lote
        WHERE {stock.LOTE_VENDIBLE_SQL}
        GROUP BY p.id_producto
        ORDER BY demand DESC, avg_rating DESC
        LIMIT $1
        """,
        limit,
    )
    result = [
        {
            "id_producto": r["id_producto"],
            "nombre": r["nombre"],
            "avg_rating": float(r["avg_rating"]),
        }
        for r in rows
    ]
    await app.state.redis.set(key, json.dumps(result), ex=900)
    return result


async def _client_profile(app, client_id: int) -> dict | None:
    row = await fetch_row(
        app,
        """
        SELECT c.*, p.fecha_nacimiento
        FROM clientes c
        JOIN personas p USING (id_persona)
        WHERE c.id_cliente = $1
        """,
        client_id,
    )
    return dict(row) if row else None


async def recommendations_for_client(app, client_id: int, limit: int = 8):
    """Flujo completo: perfil -> filtros de seguridad -> CART -> validación de stock.

    El resultado se cachea en Redis (TTL 15 min) y se invalida cuando el cliente
    se actualiza (controllers.clients._invalidate_recommendation_cache), cuando el
    stock se mueve (controllers.inventory / controllers.sales) o cuando se llama a
    POST /recommendations/retrain.

    Además incluye el conteo actual de productos vigentes por categoría técnica,
    vinculando el catálogo con el modelo predictivo.
    """
    key = f"ml:recommendations:client:{client_id}:{limit}"
    cached = await app.state.redis.get(key)
    if cached:
        result = json.loads(cached)
        await _filter_dismissed_products(app, result, client_id)
        # Asegurarse de que el cached response incluya el producto count
        if "product_count_by_category" not in result:
            # Fetch fresh product counts from Redis
            product_counts = await _get_product_counts_from_redis(app)
            result["product_count_by_category"] = product_counts
        return result

    profile = await _client_profile(app, client_id)
    if profile is None:
        raise HTTPException(404, "Cliente no encontrado")

    # Niveles 1 y 2: filtros determinísticos de seguridad clínica y dietética.
    inference_started = time.perf_counter()
    # predicted, meta = cart.predict_category(profile)
    try:

        remote_result = await predict_remote(
            profile
        )

        predicted = remote_result["prediction"]

        meta = {
            "version": remote_result["model_version"],
            "run_id": remote_result["run_id"],
            "pod": remote_result["pod"],
            "source": "kubernetes"
        }

    except Exception as exc:

        print(
            f"[ML WARN] Inferencia remota no disponible: {exc}"
        )

        predicted = None

        meta = None

    resolution = rules.resolve_category(predicted, profile)
    restriction_report = resolution["restrictions"]

    # Nivel 3-4: el modelo decide entre las etiquetas permitidas; luego PostgreSQL
    # valida el stock vendible real (lotes con unidades y no vencidos).
    productos = await cart.compatible_products(
        app, resolution["categoria"], restriction_report["allowed"], limit
    )
    temporary_result = {"productos": productos}
    await _filter_dismissed_products(app, temporary_result, client_id)
    productos = temporary_result["productos"]

    # Obtener conteo de productos vigentes para incluir en la respuesta
    product_counts = await _get_product_counts_from_redis(app)

    advertencias = list(restriction_report["warnings"])
    if not productos:
        if resolution["categoria"]:
            advertencias.append(
                "No hay productos con stock vendible en la categoría recomendada ni en las "
                "categorías compatibles (el stock restante puede estar en lotes vencidos)."
            )
        else:
            advertencias.append("No hay ninguna categoría técnica permitida para tu perfil.")

    result = {
        "categoria": resolution["categoria"],
        "categoria_nombre": label_name(resolution["categoria"]),
        "fuente": resolution["fuente"],
        "prediccion_modelo": resolution["prediccion_modelo"],
        "modelo": cart.model_info(meta),
        "restricciones_aplicadas": restriction_report["applied"],
        "advertencias": advertencias,
        "productos": productos,
        "product_count_by_category": product_counts,
    }

    runtime = (meta or {}).get("_runtime") or {}
    missing_fields = []
    if profile.get("imc") is None:
        missing_fields.append("imc")
    if profile.get("fecha_nacimiento") is None:
        missing_fields.append("edad")
    for field in ("objetivo", "somatotipo", "nivel_experiencia"):
        if not profile.get(field):
            missing_fields.append(field)
    if resolution["fuente"] == "modelo":
        utilidad = "modelo_aplicado_con_stock" if productos else "modelo_aplicado_sin_stock"
    elif runtime:
        utilidad = "prediccion_reemplazada_por_reglas"
    else:
        utilidad = "sin_modelo_utilizable"
    observation = {
        "registrado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "cliente_ref": hmac.new(
            settings.app_secret_key.encode("utf-8"),
            str(client_id).encode("ascii"),
            hashlib.sha256,
        ).hexdigest()[:10],
        "features": runtime.get("features", {}),
        "campos_sin_dato": missing_fields,
        "calidad_entrada": "completa" if not missing_fields else "parcial",
        "prediccion_cart": predicted,
        "categoria_final": resolution["categoria"],
        "fuente_final": resolution["fuente"],
        "cart_ejecutado": bool(runtime),
        "cart_aplicado": resolution["fuente"] == "modelo",
        "confianza_hoja": runtime.get("confidence"),
        "modelo_version": (meta or {}).get("version"),
        "productos_disponibles": len(productos),
        "restricciones_aplicadas": len(restriction_report["applied"]),
        "utilidad_tecnica": utilidad,
        "duracion_ms": round((time.perf_counter() - inference_started) * 1000, 1),
    }
    try:
        await push_runtime_observation(app, observation)
    except Exception as exc:
        # El monitor es observabilidad: no debe impedir una recomendación al cliente.
        print(f"[ML WARN] No se pudo guardar la observación CART: {exc}")

    await app.state.redis.set(key, json.dumps(result), ex=900)
    return result


async def recommendation_feedback(app, client_id: int, product_id: int, helpful: bool) -> dict:
    """Registra una señal explícita y convierte los votos positivos en ejemplos CART."""
    from .features import edad_from_fecha_nacimiento

    recommendations = await recommendations_for_client(app, client_id, 8)
    product = next(
        (item for item in recommendations.get("productos", []) if int(item["id_producto"]) == product_id),
        None,
    )
    if not product:
        raise HTTPException(404, "el producto ya no está entre tus recomendaciones vigentes")
    field = _recommendation_feedback_ref(client_id, product_id)
    if not helpful:
        await delete_recommendation_feedback(app, field)
        await dismiss_recommendation(app, field)
        return {"respuesta": "no", "incluida_para_reentrenamiento": False}

    profile = await _client_profile(app, client_id)
    if profile is None:
        raise HTTPException(404, "perfil de cliente no encontrado")
    sample = {
        key: int(bool(profile.get(key)))
        for key in (
            "hipertension", "sensibilidad_cafeina", "afeccion_renal", "afeccion_hepatica",
            "diabetes", "restriccion_azucar", "intolerancia_lactosa", "celiaquia", "vegano",
            "vegetariano", "objetivo", "imc", "somatotipo", "nivel_experiencia",
        )
    }
    sample["imc"] = float(profile["imc"]) if profile.get("imc") is not None else None
    for key in ("objetivo", "somatotipo", "nivel_experiencia"):
        sample[key] = profile.get(key)
    sample["edad"] = edad_from_fecha_nacimiento(profile.get("fecha_nacimiento"))
    sample["categoria"] = product.get("categoria_tecnica")
    feedback = await get_recommendation_feedback(app)
    if field not in feedback and len(feedback) >= 500:
        raise HTTPException(429, "se alcanzó el límite temporal de comentarios; inténtalo más tarde")
    await set_recommendation_feedback(app, field, {
        "sample": sample,
        "producto_id": product_id,
        "registrado_en": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    })
    return {"respuesta": "si", "incluida_para_reentrenamiento": True}


def _recommendation_feedback_ref(client_id: int, product_id: int) -> str:
    return hmac.new(
        settings.app_secret_key.encode("utf-8"),
        f"{client_id}:{product_id}".encode("ascii"),
        hashlib.sha256,
    ).hexdigest()


async def _filter_dismissed_products(app, result: dict, client_id: int) -> None:
    products = result.get("productos", [])
    refs = {
        int(product["id_producto"]): _recommendation_feedback_ref(client_id, int(product["id_producto"]))
        for product in products
    }
    dismissed = await get_dismissed_recommendations(app, list(refs.values()))
    result["productos"] = [
        product for product in products
        if refs[int(product["id_producto"])] not in dismissed
    ]


async def _get_product_counts_from_redis(app) -> dict[str, int]:
    """Obtener el conteo de productos vigentes por categoría desde Redis."""
    import json as _json
    key = "ml:product:counts"
    cached = await app.state.redis.get(key)
    if cached:
        return _json.loads(cached)
    # Si no hay caché, devolver ceros por defecto
    return {label: 0 for label in LABEL_ORDER}


async def add_knowledge(app, text):
    await push_knowledge(app, text)
    return {
        "status": "ok",
        "message": "conocimiento añadido para finetuning",
    }


async def knowledge_sample(app, limit: int = 10):
    items = await get_knowledge_sample(app, limit)
    return {
        "count": len(items),
        "items": items,
    }


async def trigger_retrain(app):
    await invalidate_pattern(app, "ml:recommendations:*")
    # También actualizar el conteo de productos en Redis después del retraining
    try:
        if settings.redis_dsn:
            await train_cart._post_train_cache_update(app)
    except Exception as exc:
        print(f"[ML WARN] No se pudo actualizar el conteo de productos en Redis tras retrain: {exc}")
    return {
        "status": "ok",
        "message": "caché predictiva invalidada; el próximo acceso recalculará recomendaciones",
    }
