import json
from typing import List, Optional

import redis.asyncio as aioredis

from .settings import settings

# Cola de conocimiento para el próximo fine-tuning del modelo de recomendaciones.
# Definida aquí para que el endpoint y el panel de desarrollo no la dupliquen.
FINETUNING_KEY = "ml:finetuning:knowledge"
RUNTIME_OBSERVATIONS_KEY = "ml:runtime:observations"
RECOMMENDATION_FEEDBACK_KEY = "ml:recommendations:feedback"
RECOMMENDATION_DISMISSALS_KEY = "ml:recommendations:dismissals"


async def connect_cache(app) -> None:
    app.state.redis = aioredis.from_url(settings.redis_dsn, decode_responses=True)
    await app.state.redis.ping()


async def close_cache(app) -> None:
    redis: Optional[aioredis.Redis] = getattr(app.state, "redis", None)
    if redis:
        await redis.aclose()


async def invalidate_pattern(app, pattern: str) -> int:
    """Borra las claves de Redis que casan con `pattern`. Devuelve cuántas borró.

    Usa SCAN (nunca KEYS, que bloquea el servidor) y degrada sin propagar el error:
    una caché que no se puede limpiar sólo provoca un recálculo, nunca un 500.
    """
    redis: Optional[aioredis.Redis] = getattr(app.state, "redis", None)
    if not redis:
        return 0
    try:
        keys = [key async for key in redis.scan_iter(pattern)]
        if keys:
            await redis.delete(*keys)
        return len(keys)
    except Exception as exc:
        print(f"[REDIS WARN] No se pudo invalidar '{pattern}': {exc}")
        return 0


async def push_knowledge(app, text: str) -> None:
    await app.state.redis.lpush(FINETUNING_KEY, text)


async def get_knowledge_sample(app, limit: int = 10) -> List[str]:
    return await app.state.redis.lrange(FINETUNING_KEY, 0, max(0, limit - 1))


async def push_runtime_observation(app, observation: dict) -> None:
    """Guarda una observación anónima de inferencia para el monitor en vivo (24 h)."""
    redis = getattr(app.state, "redis", None)
    if not redis:
        return
    await redis.lpush(RUNTIME_OBSERVATIONS_KEY, json.dumps(observation, ensure_ascii=False))
    await redis.ltrim(RUNTIME_OBSERVATIONS_KEY, 0, 199)
    await redis.expire(RUNTIME_OBSERVATIONS_KEY, 24 * 60 * 60)


async def get_runtime_observations(app, limit: int = 100) -> list[dict]:
    """Devuelve inferencias recientes en orden cronológico inverso."""
    redis = getattr(app.state, "redis", None)
    if not redis:
        return []
    raw = await redis.lrange(RUNTIME_OBSERVATIONS_KEY, 0, max(0, min(limit, 200) - 1))
    observations = []
    for item in raw:
        try:
            observations.append(json.loads(item))
        except (TypeError, json.JSONDecodeError):
            continue
    return observations


async def set_recommendation_feedback(app, field: str, value: dict) -> None:
    await app.state.redis.hset(RECOMMENDATION_FEEDBACK_KEY, field, json.dumps(value, ensure_ascii=False))


async def delete_recommendation_feedback(app, field: str) -> None:
    await app.state.redis.hdel(RECOMMENDATION_FEEDBACK_KEY, field)


async def get_recommendation_feedback(app) -> dict[str, dict]:
    redis = getattr(app.state, "redis", None)
    if not redis:
        return {}
    raw = await redis.hgetall(RECOMMENDATION_FEEDBACK_KEY)
    result = {}
    for field, value in raw.items():
        try:
            result[field] = json.loads(value)
        except (TypeError, json.JSONDecodeError):
            continue
    return result


async def dismiss_recommendation(app, field: str) -> None:
    redis = getattr(app.state, "redis", None)
    if redis:
        await redis.sadd(RECOMMENDATION_DISMISSALS_KEY, field)


async def get_dismissed_recommendations(app, fields: list[str]) -> set[str]:
    redis = getattr(app.state, "redis", None)
    if not redis or not fields:
        return set()
    pipe = redis.pipeline()
    for field in fields:
        pipe.sismember(RECOMMENDATION_DISMISSALS_KEY, field)
    values = await pipe.execute()
    return {field for field, dismissed in zip(fields, values) if dismissed}
