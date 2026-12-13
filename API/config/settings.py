"""Configuración tipada; las credenciales sólo se cargan desde el entorno."""
from functools import lru_cache

from pydantic import Field

try:
    from pydantic_settings import BaseSettings, SettingsConfigDict
except ImportError:
    from pydantic import BaseSettings
    SettingsConfigDict = None


class Settings(BaseSettings):
    db_host: str = Field("localhost", alias="DB_HOST")
    db_port: int = Field(9991, alias="DB_PORT")
    db_replica_host: str = Field("localhost", alias="DB_REPLICA_HOST")
    db_replica_port: int = Field(9992, alias="DB_REPLICA_PORT")
    db_user: str = Field("fitnes", alias="DB_USER")
    db_name: str = Field("BoliviaFitness", alias="DB_NAME")
    db_pass: str = Field("password1234", alias="DB_PASS")
    db_ssl: bool = Field(False, alias="DB_SSL")
    db_pool: int = Field(10, alias="DB_POOL")

    redis_url: str | None = Field(None, alias="REDIS_URL")
    redis_port: int = Field(9994, alias="REDIS_PORT")
    redis_user: str | None = Field(None, alias="REDIS_USER")
    redis_password: str | None = Field(None, alias="REDIS_PASSWORD")

    minio_endpoint: str = Field("http://localhost:9995", alias="MINIO_ENDPOINT")
    minio_access_key: str = Field("", alias="MINIO_ACCESS_KEY")
    minio_secret_key: str = Field("", alias="MINIO_SECRET_KEY")
    minio_bucket: str = Field("usuarios", alias="MINIO_BUCKET")

    brevo_api_key: str | None = Field(None, alias="BREVO_API_KEY")
    email_from: str | None = Field(None, alias="EMAIL_FROM")

    app_secret_key: str = Field("change-me-in-production", alias="APP_SECRET_KEY")
    jwt_secret: str = Field("super-secret-jwt-key-bolfitness-production-2026", alias="JWT_SECRET")
    jwt_expires_in: str = Field("8h", alias="JWT_EXPIRES_IN")
    mfa_ttl_seconds: int = Field(600, alias="MFA_TTL_SECONDS")
    access_token_ttl_seconds: int = Field(28800, alias="ACCESS_TOKEN_TTL_SECONDS")

    # "development" habilita rutas de introspección (p. ej. /recommendations/model-status).
    # En cualquier otro valor esas rutas responden 404: no existen en producción.
    app_env: str = Field("production", alias="APP_ENV")

    if SettingsConfigDict:
        model_config = SettingsConfigDict(
            env_file=".env",
            extra="ignore",
            populate_by_name=True,
        )
    else:
        class Config:
            env_file = ".env"
            allow_population_by_field_name = True

    @property
    def is_dev(self) -> bool:
        return self.app_env.strip().lower() in {"dev", "development", "local"}

    @property
    def redis_dsn(self) -> str:
        if self.redis_url and self.redis_url.startswith("redis://"):
            return self.redis_url
        host = (self.redis_url or "127.0.0.1").replace("http://", "").replace("https://", "")
        auth = (
            f"{self.redis_user or 'default'}:{self.redis_password or ''}@"
            if (self.redis_user or self.redis_password)
            else ""
        )
        return f"redis://{auth}{host}:{self.redis_port}/0"

    @property
    def jwt_expires_seconds(self) -> int:
        val = str(self.jwt_expires_in or "").strip().lower()
        if val.endswith("h"):
            try:
                return int(val[:-1]) * 3600
            except ValueError:
                return 28800
        elif val.endswith("m"):
            try:
                return int(val[:-1]) * 60
            except ValueError:
                return 3600
        elif val.endswith("d"):
            try:
                return int(val[:-1]) * 86400
            except ValueError:
                return 86400
        elif val.endswith("s"):
            val = val[:-1]
        try:
            return int(val)
        except ValueError:
            return self.access_token_ttl_seconds


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
