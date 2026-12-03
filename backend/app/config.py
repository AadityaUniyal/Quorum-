import os

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.config_validator import ConfigValidator


_probe_cache: dict[tuple[str, int], tuple[bool, float]] = {}


def service_reachable(host: str, port: int, ttl: float = 60.0) -> bool:
    """Cheap TCP reachability check, cached so hot paths never wait on a dead dependency."""
    import socket
    import time

    key = (host, int(port))
    now = time.time()
    hit = _probe_cache.get(key)
    if hit and now - hit[1] < ttl:
        return hit[0]
    try:
        socket.create_connection(key, timeout=0.3).close()
        ok = True
    except OSError:
        ok = False
    _probe_cache[key] = (ok, now)
    return ok


class Settings(BaseSettings):
    # App General Config
    APP_NAME: str = "Quorum AI Platform"
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "development")
    DEBUG: bool = os.getenv("DEBUG", "true").lower() in ("true", "1", "t")

    # Database Config
    DATABASE_URL: str = os.getenv("DATABASE_URL") or "sqlite:///./test.db"

    # Security & Auth Config
    # Dev-only default. ConfigValidator refuses to boot in production with this value.
    DEV_JWT_SECRET: str = "docintel_dev_secret_key_change_in_production_32bytes_minimum"
    JWT_SECRET_KEY: str = os.getenv("JWT_SECRET_KEY") or os.getenv("SECRET_KEY") or DEV_JWT_SECRET
    JWT_SECRET_KEYS_ROTATION: str = os.getenv("JWT_SECRET_KEYS_ROTATION", "")  # Comma-separated previous valid keys
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Cookie Config
    COOKIE_SECURE: bool = os.getenv("COOKIE_SECURE", "false").lower() in ("true", "1", "t")
    COOKIE_DOMAIN: str | None = os.getenv("COOKIE_DOMAIN") or None
    COOKIE_SAMESITE: str = os.getenv("COOKIE_SAMESITE", "lax")

    # Object Storage Config (local / minio / s3)
    STORAGE_BACKEND: str = os.getenv("STORAGE_BACKEND", "local")
    STORAGE_LOCAL_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads")
    MINIO_ENDPOINT: str = os.getenv("MINIO_ENDPOINT", "localhost:9000")
    MINIO_ACCESS_KEY: str = os.getenv("MINIO_ACCESS_KEY", "minioadmin")
    MINIO_SECRET_KEY: str = os.getenv("MINIO_SECRET_KEY", "minioadmin")
    MINIO_BUCKET: str = os.getenv("MINIO_BUCKET", "docintel-uploads")
    MINIO_SECURE: bool = os.getenv("MINIO_SECURE", "false").lower() in ("true", "1", "t")
    AWS_REGION: str = os.getenv("AWS_REGION", "us-east-1")
    AWS_ACCESS_KEY_ID: str | None = os.getenv("AWS_ACCESS_KEY_ID")
    AWS_SECRET_ACCESS_KEY: str | None = os.getenv("AWS_SECRET_ACCESS_KEY")
    S3_BUCKET_NAME: str = os.getenv("S3_BUCKET_NAME", "docintel-uploads")

    # AI Config
    GEMINI_API_KEY: str | None = os.getenv("GEMINI_API_KEY")
    GOOGLE_APPLICATION_CREDENTIALS: str | None = os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
    GOOGLE_CLOUD_PROJECT: str | None = os.getenv("GOOGLE_CLOUD_PROJECT") or os.getenv("GCP_PROJECT")
    GOOGLE_CLOUD_LOCATION: str = os.getenv("GOOGLE_CLOUD_LOCATION", "us-central1")
    GOOGLE_GENAI_USE_ENTERPRISE: bool = os.getenv("GOOGLE_GENAI_USE_ENTERPRISE", "true").lower() in ("true", "1", "t")
    EMBEDDING_PROVIDER: str = os.getenv("EMBEDDING_PROVIDER", "local")  # "local" or "gemini"
    # If this model is retired, app.services.llm switches to the newest served Flash model and logs which one.
    LLM_MODEL: str = os.getenv("LLM_MODEL", "gemini-2.5-flash")
    LLM_OFFLINE_MOCK_FALLBACK: bool = os.getenv("LLM_OFFLINE_MOCK_FALLBACK", "false").lower() in ("true", "1", "t")

    # Groq High-Speed Secondary Inference
    GROQ_API_KEY: str | None = os.getenv("GROQ_API_KEY")
    GROQ_MODEL: str = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

    # LLM Fallback & Ollama Configuration
    LLM_FALLBACK_ENABLED: bool = True
    LLM_PREFERRED_PROVIDER: str = os.getenv("LLM_PREFERRED_PROVIDER", "gemini")  # "gemini", "groq", or "local"
    LLM_SECONDARY_PROVIDER: str | None = os.getenv("LLM_SECONDARY_PROVIDER", "groq")
    LLM_SECONDARY_API_KEY: str | None = os.getenv("LLM_SECONDARY_API_KEY")
    LLM_SECONDARY_MODEL: str | None = os.getenv("LLM_SECONDARY_MODEL")
    OLLAMA_BASE_URL: str = os.getenv("OLLAMA_BASE_URL") or os.getenv("LLM_TERTIARY_OLLAMA_URL", "http://localhost:11434")
    OLLAMA_MODEL: str = os.getenv("OLLAMA_MODEL") or os.getenv("LLM_TERTIARY_MODEL", "llama3.1:8b")

    # LLM Retry Configuration
    LLM_MAX_RETRIES: int = 2
    LLM_RETRY_DELAY_SECONDS: float = 1.0
    LLM_TIMEOUT_SECONDS: int = 10

    # Broker & Cache Config
    CLOUDAMQP_URL: str | None = os.getenv("CLOUDAMQP_URL") or os.getenv("RABBITMQ_URL")
    RABBITMQ_HOST: str = os.getenv("RABBITMQ_HOST", "localhost")
    RABBITMQ_PORT: int = int(os.getenv("RABBITMQ_PORT", "5672"))
    RABBITMQ_USER: str = os.getenv("RABBITMQ_USER", "guest")
    RABBITMQ_PASS: str = os.getenv("RABBITMQ_PASS", "guest")
    RABBITMQ_VHOST: str = os.getenv("RABBITMQ_VHOST", "/")

    # Transactional Outbox Relay Config
    OUTBOX_RELAY_ENABLED: bool = os.getenv("OUTBOX_RELAY_ENABLED", "true").lower() in ("true", "1", "t")
    OUTBOX_RELAY_INTERVAL_SECONDS: float = float(os.getenv("OUTBOX_RELAY_INTERVAL_SECONDS", "2.0"))

    # Upstash Redis & Local Redis
    UPSTASH_REDIS_REST_URL: str | None = os.getenv("UPSTASH_REDIS_REST_URL")
    UPSTASH_REDIS_REST_TOKEN: str | None = os.getenv("UPSTASH_REDIS_REST_TOKEN")
    REDIS_HOST: str = os.getenv("REDIS_HOST", "localhost")
    REDIS_PORT: int = int(os.getenv("REDIS_PORT", "6379"))
    REDIS_PASSWORD: str | None = os.getenv("REDIS_PASSWORD") or None
    REDIS_URL: str = os.getenv("REDIS_URL", "")

    @model_validator(mode="after")
    def _compute_redis_url(self) -> "Settings":
        if not self.REDIS_URL:
            # Auto-synthesize Redis TLS URL from Upstash REST credentials if provided
            if self.UPSTASH_REDIS_REST_TOKEN and self.UPSTASH_REDIS_REST_URL:
                clean_host = self.UPSTASH_REDIS_REST_URL.replace("https://", "").replace("http://", "").strip("/")
                self.REDIS_URL = f"rediss://default:{self.UPSTASH_REDIS_REST_TOKEN}@{clean_host}:6379"
            else:
                password_part = f":{self.REDIS_PASSWORD}@" if self.REDIS_PASSWORD else ""
                self.REDIS_URL = f"redis://{password_part}{self.REDIS_HOST}:{self.REDIS_PORT}/0"
        return self

    @property
    def redis_configured(self) -> bool:
        """True only when a Redis endpoint is configured AND reachable (probed once a minute, 0.3s max)."""
        if os.getenv("REDIS_URL") or os.getenv("UPSTASH_REDIS_REST_URL"):
            return True
        if os.getenv("REDIS_HOST"):
            return service_reachable(self.REDIS_HOST, self.REDIS_PORT)
        return False

    @property
    def broker_configured(self) -> bool:
        """True only when a RabbitMQ endpoint is configured AND reachable."""
        if self.CLOUDAMQP_URL:
            return True
        if os.getenv("RABBITMQ_HOST"):
            return service_reachable(self.RABBITMQ_HOST, self.RABBITMQ_PORT)
        return False

    def get_redis_url(self) -> str:
        """Return the Redis connection URL."""
        return self.REDIS_URL

    def get_all_jwt_secrets(self) -> list[str]:
        """Return primary JWT secret followed by any rotation keys."""
        secrets_list = [self.JWT_SECRET_KEY]
        if self.JWT_SECRET_KEYS_ROTATION:
            for k in self.JWT_SECRET_KEYS_ROTATION.split(","):
                k_clean = k.strip()
                if k_clean and k_clean not in secrets_list:
                    secrets_list.append(k_clean)
        return secrets_list

    # Storage & RAG Directories
    UPLOAD_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads")
    CHROMA_PERSIST_DIR: str = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "chroma_db")

    # CORS
    CORS_ORIGINS: str = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    # Empty by default: with credentialed CORS, only explicitly listed origins are trusted.
    # (Set e.g. https://quorum-os-.*-team\.vercel\.app for preview deploys you own.)
    CORS_ORIGIN_REGEX: str = os.getenv("CORS_ORIGIN_REGEX", "")

    # No email provider is wired up yet, so verification links can't be delivered.
    # Leave false until one is; otherwise every non-first signup in production is locked out.
    REQUIRE_EMAIL_VERIFICATION: bool = os.getenv("REQUIRE_EMAIL_VERIFICATION", "false").lower() in ("true", "1", "t")

    # Role assigned to self-registered users (first user is always ADMIN)
    DEFAULT_SIGNUP_ROLE: str = os.getenv("DEFAULT_SIGNUP_ROLE", "OPERATOR")
    # Who becomes ADMIN on sign-up (comma-separated emails). In production this is the only way to get an admin:
    # the first-user-is-admin shortcut applies to development databases only.
    ADMIN_EMAILS: str = os.getenv("ADMIN_EMAILS", "")
    # One-click guest workspaces on the real pipeline, deleted with their data after GUEST_TTL_HOURS.
    GUEST_SESSIONS_ENABLED: bool = os.getenv("GUEST_SESSIONS_ENABLED", "true").lower() in ("true", "1", "t")
    GUEST_TTL_HOURS: float = float(os.getenv("GUEST_TTL_HOURS", "24"))
    APP_BASE_URL: str = os.getenv("APP_BASE_URL", "http://localhost:3000")

    def get_cors_origins(self) -> list[str]:
        """Return CORS_ORIGINS as a parsed list."""
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    # Observability
    SENTRY_DSN: str | None = os.getenv("SENTRY_DSN")
    OTLP_ENDPOINT: str = os.getenv("OTLP_ENDPOINT", "")  # empty = tracing export disabled

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()

# Ensure storage directories exist
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs(settings.CHROMA_PERSIST_DIR, exist_ok=True)

# Run validation on startup
ConfigValidator.validate(settings)
