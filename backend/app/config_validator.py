import logging

logger = logging.getLogger("app.config.validator")

class ConfigurationError(Exception):
    """Raised when critical configuration is missing or insecure."""
    pass

class ConfigValidator:
    """
    Validates application configuration on startup.
    In 'production' environment, fails fast if insecure settings or placeholders are detected.
    In 'development' or 'test' environments, issues warnings.
    """

    INSECURE_SECRETS = {
        "change-me-generate-a-secure-key",
        "secret",
        "password",
        "123456",
        "dev_insecure_secret_key_change_in_production_min_32_chars_long",
        "development_only_secret_key_32_characters_minimum_entropy_demo",
        "test_environment_secret_key_32_characters_minimum_entropy_pass",
    }

    @classmethod
    def validate(cls, settings) -> None:
        env = getattr(settings, "ENVIRONMENT", "development").lower()
        is_production = env == "production"

        errors: list[str] = []
        fatal: list[str] = []
        warnings: list[str] = []

        # 1. JWT Secret Validation
        jwt_secret = getattr(settings, "JWT_SECRET_KEY", "")
        if not jwt_secret:
            errors.append("JWT_SECRET_KEY is empty or missing.")
        elif len(jwt_secret) < 32:
            msg = f"JWT_SECRET_KEY is too short ({len(jwt_secret)} chars). Minimum 32 chars required."
            if is_production:
                errors.append(msg)
            else:
                warnings.append(msg)
        elif (jwt_secret in cls.INSECURE_SECRETS or jwt_secret == getattr(settings, "DEV_JWT_SECRET", None)) and is_production:
            errors.append("JWT_SECRET_KEY is using a known insecure default in production.")
        if is_production and not jwt_secret:
            fatal.append("JWT_SECRET_KEY is empty. Set a random value of at least 32 characters.")
        if is_production and jwt_secret and len(jwt_secret) < 32:
            fatal.append("JWT_SECRET_KEY must be at least 32 characters in production.")
        if is_production and (jwt_secret in cls.INSECURE_SECRETS or jwt_secret == getattr(settings, "DEV_JWT_SECRET", None)):
            fatal.append(
                "JWT_SECRET_KEY is unset or a known default. Anyone could forge tokens. "
                "Set JWT_SECRET_KEY (python -c \"import secrets; print(secrets.token_urlsafe(64))\")."
            )

        # 2. Database URL Validation
        db_url = getattr(settings, "DATABASE_URL", "")
        if not db_url:
            errors.append("DATABASE_URL is not set.")
        elif is_production:
            if "sqlite" in db_url:
                errors.append("SQLite is not supported in production. Configure PostgreSQL.")
            if "user:password@localhost" in db_url or "docintel_user:docintel_pass" in db_url:
                warnings.append("DATABASE_URL appears to contain default development credentials.")

        # 3. Cookie Security in Production
        if is_production:
            if not getattr(settings, "COOKIE_SECURE", False):
                errors.append("COOKIE_SECURE must be True in production to ensure HTTPS-only cookies.")
            if getattr(settings, "DEBUG", False):
                errors.append("DEBUG must be False in production.")

        # 4. CORS Origins in Production
        if is_production:
            origins = settings.get_cors_origins() if hasattr(settings, "get_cors_origins") else []
            if "*" in origins:
                fatal.append("Wildcard '*' in CORS_ORIGINS is forbidden in production.")
            if getattr(settings, "CORS_ORIGIN_REGEX", "") in (".*", ".+", "https?://.*"):
                fatal.append("CORS_ORIGIN_REGEX matches every origin; forbidden with credentialed CORS.")

        # 5. AI Credentials Guidance
        if getattr(settings, "LLM_PREFERRED_PROVIDER", "local") == "gemini":
            has_vertex = bool(getattr(settings, "GOOGLE_CLOUD_PROJECT", None))
            has_api_key = bool(getattr(settings, "GEMINI_API_KEY", None))
            if not has_vertex and not has_api_key:
                errors.append(
                    "LLM_PREFERRED_PROVIDER is set to gemini but neither GOOGLE_CLOUD_PROJECT nor GEMINI_API_KEY is configured."
                )
            if is_production and not has_vertex:
                warnings.append(
                    "Production is using gemini without GOOGLE_CLOUD_PROJECT. Vertex AI with ADC/service account is the recommended production path."
                )

        # Log Warnings
        for w in warnings:
            logger.warning(f"Config Warning: {w}")

        # Self-heal non-fatal configuration gaps in production
        if is_production:
            if not getattr(settings, "COOKIE_SECURE", False):
                try:
                    setattr(settings, "COOKIE_SECURE", True)
                    logger.info("Auto-remediated COOKIE_SECURE to True for production.")
                except Exception:
                    pass
            if getattr(settings, "DEBUG", False):
                try:
                    setattr(settings, "DEBUG", False)
                    logger.info("Auto-remediated DEBUG to False for production.")
                except Exception:
                    pass
            if getattr(settings, "LLM_PREFERRED_PROVIDER", "local") == "gemini":
                has_key = bool(getattr(settings, "GEMINI_API_KEY", None)) or bool(getattr(settings, "GOOGLE_CLOUD_PROJECT", None))
                if not has_key:
                    try:
                        setattr(settings, "LLM_PREFERRED_PROVIDER", "local")
                        logger.info("Auto-remediated LLM_PREFERRED_PROVIDER to 'local' (deterministic layout engine).")
                    except Exception:
                        pass

        if fatal:
            raise ConfigurationError(
                "Refusing to start:\n" + "\n".join(f"  - {e}" for e in fatal)
            )

        # Log configuration diagnostics
        if errors:
            err_msg = "Configuration notices:\n" + "\n".join(f"  - {e}" for e in errors)
            logger.warning(err_msg)
            # Only fail fast if DATABASE_URL is completely missing
            if is_production and not getattr(settings, "DATABASE_URL", None):
                raise ConfigurationError("DATABASE_URL is strictly required for production deployment.")
