from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Personal App SaaS"
    app_env: str = "development"
    api_v1_prefix: str = "/api/v1"
    public_base_url: str = "http://localhost:8000"
    internal_backend_url: str = ""
    frontend_origin: str = "http://localhost:5173"
    seed_anchor_tenant: bool = True

    jwt_secret_key: str = "dev-jwt-secret-key-change-in-production-32chars"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 1440
    credentials_encryption_key: str = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="

    database_url: str = "sqlite+aiosqlite:///./personal_app_dev.db"
    redis_url: str = "redis://localhost:6379/0"

    s3_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    s3_bucket_name: str = "personal-app-videos"
    s3_public_base_url: str = "https://cdn.example.com"

    waha_base_url: str = "http://localhost:3000"
    waha_api_key: str = "waha-internal-secret-key"
    waha_webhook_secret: str = "waha-webhook-hmac-secret"

    evolution_base_url: str = "http://localhost:8080"
    evolution_global_api_key: str = "evolution-internal-secret-key"
    evolution_webhook_secret: str = "evolution-webhook-secret"

    meta_graph_api_version: str = "v21.0"
    meta_webhook_verify_token: str = "meta-webhook-verify-token-change-me"
    meta_app_secret: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
