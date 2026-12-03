"""
LLM Service with Retry and Fallback Chain
Implements Roadmap 1.3: Agent retry with exponential backoff + LLM fallback chain
"""
import asyncio
import logging
import re
import time

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore
    types = None  # type: ignore
from tenacity import (
    before_sleep_log,
    retry,
    retry_if_exception_type,
    stop_after_attempt,
    wait_exponential,
)

from app.config import settings

logger = logging.getLogger(__name__)


class LLMError(Exception):
    """Base exception for LLM-related errors"""
    pass


class LLMTimeoutError(LLMError):
    """Raised when LLM request times out"""
    pass


class LLMProviderError(LLMError):
    """Raised when a specific LLM provider fails"""
    pass


class LLMConfigError(LLMError):
    """A failure that retrying cannot fix (unknown model, rejected key, invalid request). Never retried."""
    pass


class LLMBusyError(LLMError):
    """The provider is rate-limited or overloaded. Not retried: the call moves on to the next provider, and this
    provider is skipped until its cool-down ends."""
    pass


_BUSY_MARKERS = (
    "RESOURCE_EXHAUSTED", "rate_limit_exceeded", "Too Many Requests", "UNAVAILABLE", "overloaded", "high demand",
)
_cooldown_until: dict[str, float] = {}


def is_busy_error(err: BaseException | str) -> bool:
    return any(m in str(err) for m in _BUSY_MARKERS)


def cooling_down(provider: str) -> bool:
    return time.monotonic() < _cooldown_until.get(provider, 0.0)


def start_cooldown(provider: str, err: BaseException | str) -> float:
    """Skip `provider` for as long as it asked (\"retry in 45.6s\"), else 60s for a quota error or 20s for overload."""
    text = str(err)
    asked = re.search(r"retry in ([\d.]+)\s*s", text, re.IGNORECASE) or re.search(r"retryDelay'?:\s*'(\d+)s", text)
    default = 60.0 if ("RESOURCE_EXHAUSTED" in text or "rate_limit" in text or "Too Many" in text) else 20.0
    seconds = min(float(asked.group(1)), 300.0) if asked else default
    _cooldown_until[provider] = time.monotonic() + seconds
    logger.warning(f"{provider} is rate-limited or overloaded; using the next provider for {seconds:.0f}s.")
    return seconds


# Provider error markers for failures that are permanent for this request, and for "that model is gone".
_PERMANENT_MARKERS = (
    "NOT_FOUND", "PERMISSION_DENIED", "UNAUTHENTICATED", "API_KEY_INVALID", "INVALID_ARGUMENT",
    "model_not_found", "model_decommissioned", "invalid_api_key",
)
_MISSING_MODEL_MARKERS = ("NOT_FOUND", "model_not_found", "model_decommissioned", "does not exist")
# Name fragments of models that are not general text models, or are previews that can disappear without notice.
_NOT_GENERAL_PURPOSE = (
    "embedding", "lite", "preview", "exp", "tts", "image", "live", "audio", "vision", "thinking", "8b", "learnlm", "aqa",
)


def is_permanent_error(err: BaseException | str) -> bool:
    return any(m in str(err) for m in _PERMANENT_MARKERS)


def is_missing_model_error(err: BaseException | str) -> bool:
    return any(m in str(err) for m in _MISSING_MODEL_MARKERS)


def pick_gemini_model(names: list[str]) -> str | None:
    """The newest stable, general-purpose Flash model among the names the API serves ("models/" prefix optional)."""

    def version(n: str) -> tuple[int, int]:
        m = re.search(r"gemini-(\d+)(?:\.(\d+))?", n)
        return (int(m.group(1)), int(m.group(2) or 0)) if m else (-1, 0)

    flash = [n.removeprefix("models/") for n in names if "flash" in n]
    stable = [n for n in flash if not any(t in n for t in _NOT_GENERAL_PURPOSE)]
    pool = stable or [n for n in flash if "embedding" not in n]
    # Highest version first; among equals the shortest name, i.e. the plain alias rather than a pinned build.
    return max(pool, key=lambda n: (version(n), -len(n)), default=None)


def pick_groq_model(ids: list[str]) -> str | None:
    """A general chat model among the ids Groq serves, preferring the large Llama 'versatile' family."""
    usable = [
        i for i in ids
        if not any(t in i for t in ("whisper", "guard", "tts", "playai", "orpheus", "compound", "prompt"))
    ]

    def size(i: str) -> int:
        """Parameter count in billions from the id ('...-120b' -> 120), compared as a number, not as text."""
        return max((int(n) for n in re.findall(r"(\d+)b\b", i)), default=0)

    for family in ("versatile", "llama", "gpt-oss", "qwen"):
        hits = [i for i in usable if family in i]
        if hits:
            return max(hits, key=lambda i: (size(i), i))
    return usable[0] if usable else None


# Set once a configured model turns out to be retired, so later calls go straight to the working one.
_gemini_model_override: str | None = None
_groq_model_override: str | None = None


def active_gemini_model() -> str:
    return _gemini_model_override or settings.LLM_MODEL


def active_groq_model() -> str:
    return _groq_model_override or settings.GROQ_MODEL


def _discover_gemini_model(client) -> str | None:
    try:
        names = [
            m.name for m in client.models.list()
            if m.name and (not m.supported_actions or "generateContent" in m.supported_actions)
        ]
    except Exception as e:
        logger.warning(f"Could not list Gemini models: {e}")
        return None
    return pick_gemini_model(names)


def gemini_generate(client, prompt: str, temperature: float = 0.2, max_tokens: int | None = None, model: str | None = None):
    """generate_content that survives model retirement: if the model is gone, switch to the newest served Flash
    model once (remembered for the process) and say so in the log. Synchronous; run it in a thread from async code."""
    global _gemini_model_override
    model = model or active_gemini_model()
    config = types.GenerateContentConfig(temperature=temperature, max_output_tokens=max_tokens)
    try:
        return client.models.generate_content(model=model, contents=prompt, config=config)
    except Exception as err:
        if not is_missing_model_error(err):
            raise
        replacement = _discover_gemini_model(client)
        if not replacement or replacement == model:
            raise
        logger.warning(
            f"Gemini model {model} is no longer served; using {replacement}. Set LLM_MODEL={replacement} to make it permanent."
        )
        _gemini_model_override = replacement
        return client.models.generate_content(model=replacement, contents=prompt, config=config)


def _create_gemini_client():
    """Create a Gemini client using the supported google-genai SDK."""
    if genai is None or types is None:
        raise LLMProviderError("google-genai SDK is not installed")
    if settings.GOOGLE_CLOUD_PROJECT:
        return genai.Client(
            vertexai=True,
            project=settings.GOOGLE_CLOUD_PROJECT,
            location=settings.GOOGLE_CLOUD_LOCATION,
        )
    if settings.GEMINI_API_KEY:
        return genai.Client(api_key=settings.GEMINI_API_KEY)
    raise LLMProviderError("No Gemini/Vertex credentials configured")


def _create_vertex_client():
    """Create a Vertex AI client when project credentials are configured."""
    if genai is None or types is None:
        raise LLMProviderError("google-genai SDK is not installed")
    if not settings.GOOGLE_CLOUD_PROJECT:
        raise LLMProviderError("GOOGLE_CLOUD_PROJECT not configured")
    return genai.Client(
        vertexai=True,
        project=settings.GOOGLE_CLOUD_PROJECT,
        location=settings.GOOGLE_CLOUD_LOCATION,
    )


@retry(
    stop=stop_after_attempt(settings.LLM_MAX_RETRIES),
    wait=wait_exponential(
        multiplier=settings.LLM_RETRY_DELAY_SECONDS,
        min=settings.LLM_RETRY_DELAY_SECONDS,
        max=30
    ),
    retry=retry_if_exception_type((LLMTimeoutError, LLMProviderError)),
    before_sleep=before_sleep_log(logger, logging.WARNING),
    reraise=True
)
async def call_llm_with_retry(
    prompt: str,
    model_name: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 2048,
    timeout: int | None = None
) -> str:
    """
    Call LLM with exponential backoff retry logic.

    Args:
        prompt: The prompt to send to the LLM
        model_name: Optional model override (defaults to settings.LLM_MODEL)
        temperature: Sampling temperature (0.0-1.0)
        max_tokens: Maximum tokens in response
        timeout: Request timeout in seconds (defaults to settings.LLM_TIMEOUT_SECONDS)

    Returns:
        str: LLM response text

    Raises:
        LLMError: If all retries fail
    """
    model_name = model_name or active_gemini_model()
    timeout = timeout or settings.LLM_TIMEOUT_SECONDS

    try:
        client = _create_gemini_client()
        response = await asyncio.wait_for(
            asyncio.to_thread(gemini_generate, client, prompt, temperature, max_tokens, model_name),
            timeout=timeout,
        )
        if not response or not response.text:
            raise LLMProviderError(f"Empty response from {active_gemini_model()}")
        return response.text.strip()

    except TimeoutError:
        logger.warning(f"LLM request to {model_name} timed out after {timeout}s")
        raise LLMTimeoutError(f"Request timed out after {timeout}s")

    except LLMError:
        raise

    except Exception as e:
        # Rate limits and overload: waiting seconds here would only delay the document, so hand over to the next
        # provider now and skip Gemini until it has recovered.
        if is_busy_error(e):
            start_cooldown("gemini", e)
            raise LLMBusyError(f"Gemini busy: {str(e)[:160]}") from e
        logger.error(f"LLM provider error with {model_name}: {e}")
        # A retired model or a rejected key fails the same way on every attempt: report it once, don't retry.
        if is_permanent_error(e):
            raise LLMConfigError(f"Provider error: {e}") from e
        raise LLMProviderError(f"Provider error: {e}") from e


async def call_groq(
    prompt: str,
    model: str | None = None,
    temperature: float = 0.2,
    max_tokens: int = 2048,
    timeout: int = 30,
) -> str:
    """
    Call Groq API for ultra-low latency LLM inference.
    Complements Gemini with sub-500ms response times and failover protection.
    """
    global _groq_model_override
    if not settings.GROQ_API_KEY:
        raise LLMProviderError("GROQ_API_KEY is not configured")

    try:
        from groq import AsyncGroq
        client = AsyncGroq(api_key=settings.GROQ_API_KEY)
        chosen_model = model or active_groq_model()

        async def complete(name: str):
            return await asyncio.wait_for(
                client.chat.completions.create(
                    messages=[{"role": "user", "content": prompt}],
                    model=name,
                    temperature=temperature,
                    max_tokens=max_tokens,
                ),
                timeout=timeout,
            )

        try:
            completion = await complete(chosen_model)
        except Exception as err:
            if not is_missing_model_error(err):
                raise
            served = [m.id for m in (await client.models.list()).data]
            replacement = pick_groq_model(served)
            if not replacement or replacement == chosen_model:
                raise
            logger.warning(
                f"Groq model {chosen_model} is no longer served; using {replacement}. "
                f"Set GROQ_MODEL={replacement} to make it permanent."
            )
            _groq_model_override = chosen_model = replacement
            completion = await complete(chosen_model)

        if not completion.choices or not completion.choices[0].message.content:
            raise LLMProviderError(f"Empty response from Groq ({chosen_model})")
        return completion.choices[0].message.content.strip()
    except LLMError:
        raise
    except Exception as e:
        if is_busy_error(e):
            start_cooldown("groq", e)
            raise LLMBusyError(f"Groq busy: {str(e)[:160]}") from e
        logger.warning(f"Groq API error: {e}")
        raise LLMProviderError(f"Groq error: {e}") from e


_provider_stats: dict[str, dict] = {}


def _record(provider: str, err: BaseException | None = None) -> None:
    from datetime import UTC, datetime
    s = _provider_stats.setdefault(provider, {"ok": 0, "failed": 0, "last_ok_at": None, "last_error": None})
    now = datetime.now(UTC).isoformat(timespec="seconds")
    if err is None:
        s["ok"] += 1
        s["last_ok_at"] = now
    else:
        s["failed"] += 1
        # First line only, capped: provider messages are descriptive but long, and never contain the key.
        s["last_error"] = {"at": now, "message": str(err).splitlines()[0][:240]}


def provider_status() -> dict:
    """What an operator needs to see at a glance: which providers are set up, which model each is really using,
    whether one is cooling down after a rate limit, and how calls have gone since this process started."""
    from app.services.cache import cache_backend, local_cache

    now = time.monotonic()

    def provider(name: str, configured: bool, configured_model: str, active_model: str) -> dict:
        remaining = max(0.0, _cooldown_until.get(name, 0.0) - now)
        return {
            "configured": configured,
            "configured_model": configured_model,
            "active_model": active_model,
            "switched_from_retired_model": active_model != configured_model,
            "cooling_down_seconds": round(remaining) if remaining else 0,
            **_provider_stats.get(name, {"ok": 0, "failed": 0, "last_ok_at": None, "last_error": None}),
        }

    return {
        "preferred_provider": settings.LLM_PREFERRED_PROVIDER,
        "fallback_enabled": settings.LLM_FALLBACK_ENABLED,
        "providers": {
            "gemini": provider(
                "gemini", bool(settings.GEMINI_API_KEY or settings.GOOGLE_CLOUD_PROJECT),
                settings.LLM_MODEL, active_gemini_model(),
            ),
            "groq": provider("groq", bool(settings.GROQ_API_KEY), settings.GROQ_MODEL, active_groq_model()),
        },
        "cache": {"backend": cache_backend(), **(local_cache.stats() if cache_backend() == "in-process" else {})},
    }


def _ollama_reachable() -> bool:
    """Only try Ollama when its server actually answers (probe cached for 60s), never pay a timeout per call."""
    from urllib.parse import urlparse

    from app.config import service_reachable

    u = urlparse(settings.OLLAMA_BASE_URL)
    return bool(u.hostname) and service_reachable(u.hostname, u.port or 11434)


async def call_llm_with_fallback(
    prompt: str,
    temperature: float = 0.2,
    max_tokens: int = 2048,
) -> tuple[str, str]:
    """
    Call LLM with enterprise multi-provider fallback chain:
    Primary (Gemini, LLM_MODEL) → High-Speed Secondary (Groq) → Tertiary (Ollama) → Offline Heuristic.

    Returns:
        tuple[str, str]: (response_text, provider_used)
    """
    errors = []

    # 1. Preferred Provider: Groq (if explicitly preferred)
    if settings.LLM_PREFERRED_PROVIDER == "groq" and settings.GROQ_API_KEY and not cooling_down("groq"):
        try:
            logger.info(f"Attempting Groq LLM: {active_groq_model()}")
            response = await call_groq(prompt=prompt, temperature=temperature, max_tokens=max_tokens)
            logger.info(f"✓ Groq succeeded: {active_groq_model()}")
            _record("groq")
            return response, f"groq:{active_groq_model()}"
        except Exception as e:
            logger.warning(f"✗ Groq failed: {e}")
            _record("groq", e)
            errors.append(f"Groq ({active_groq_model()}): {e}")

    # 2. Preferred Provider: Local Ollama (if preferred)
    if settings.LLM_PREFERRED_PROVIDER == "local" and settings.LLM_FALLBACK_ENABLED and _ollama_reachable():
        try:
            logger.info(f"Attempting local LLM fallback first: {settings.OLLAMA_MODEL}")
            response = await call_ollama(prompt=prompt, model=settings.OLLAMA_MODEL, temperature=temperature)
            logger.info(f"✓ Local LLM succeeded: {settings.OLLAMA_MODEL}")
            return response, f"local:{settings.OLLAMA_MODEL}"
        except Exception as e:
            logger.warning(f"✗ Local LLM failed: {e}")
            errors.append(f"Local ({settings.OLLAMA_MODEL}): {e}")

    # 3. Primary Provider: Google Gemini
    if (settings.GEMINI_API_KEY or settings.GOOGLE_CLOUD_PROJECT) and cooling_down("gemini"):
        errors.append("Primary (Gemini): cooling down after a rate limit")
    elif settings.GEMINI_API_KEY or settings.GOOGLE_CLOUD_PROJECT:
        try:
            logger.info(f"Attempting primary Gemini LLM: {active_gemini_model()}")
            response = await call_llm_with_retry(prompt=prompt, temperature=temperature, max_tokens=max_tokens)
            logger.info(f"✓ Primary Gemini succeeded: {active_gemini_model()}")
            _record("gemini")
            return response, f"primary:{active_gemini_model()}"
        except Exception as e:
            logger.warning(f"✗ Primary Gemini failed: {e}")
            _record("gemini", e)
            errors.append(f"Primary ({active_gemini_model()}): {e}")

    # 4. Secondary Provider: Groq (Ultra-fast failover if Gemini fails or is unconfigured)
    if (
        settings.LLM_FALLBACK_ENABLED and settings.GROQ_API_KEY and settings.LLM_PREFERRED_PROVIDER != "groq"
        and not cooling_down("groq")
    ):
        try:
            logger.info(f"Attempting secondary Groq LLM: {active_groq_model()}")
            response = await call_groq(prompt=prompt, temperature=temperature, max_tokens=max_tokens)
            logger.info(f"✓ Secondary Groq succeeded: {active_groq_model()}")
            _record("groq")
            return response, f"secondary_groq:{active_groq_model()}"
        except Exception as e:
            logger.warning(f"✗ Secondary Groq failed: {e}")
            _record("groq", e)
            errors.append(f"Secondary Groq ({active_groq_model()}): {e}")

    # 5. Tertiary Provider: Local Ollama
    if settings.LLM_FALLBACK_ENABLED and settings.LLM_PREFERRED_PROVIDER != "local" and _ollama_reachable():
        try:
            logger.info(f"Attempting tertiary LLM (Ollama): {settings.OLLAMA_MODEL}")
            response = await call_ollama(prompt=prompt, model=settings.OLLAMA_MODEL, temperature=temperature)
            logger.info(f"✓ Tertiary LLM (Ollama) succeeded: {settings.OLLAMA_MODEL}")
            return response, f"tertiary:{settings.OLLAMA_MODEL}"
        except Exception as e:
            logger.warning(f"✗ Tertiary LLM (Ollama) failed: {e}")
            errors.append(f"Tertiary (Ollama {settings.OLLAMA_MODEL}): {e}")

    # 6. Quaternary: Offline deterministic mock fallback if configured
    if settings.LLM_OFFLINE_MOCK_FALLBACK:
        logger.warning("All LLM providers unavailable. Utilizing offline local extractive fallback.")
        return '{"summary": "Document processed offline.", "status": "processed_offline"}', "offline_fallback"

    # All providers failed
    error_summary = "; ".join(errors)
    logger.error(f"All LLM providers failed: {error_summary}")
    raise LLMError(f"All LLM providers exhausted: {error_summary}")


async def call_ollama(
    prompt: str,
    model: str,
    temperature: float = 0.2,
) -> str:
    """
    Call local Ollama instance as tertiary fallback.

    Args:
        prompt: The prompt to send
        model: Ollama model name (e.g., "llama3.1:8b")
        temperature: Sampling temperature

    Returns:
        str: Response text

    Raises:
        LLMProviderError: If Ollama call fails
    """
    import aiohttp

    url = f"{settings.OLLAMA_BASE_URL}/api/generate"

    payload = {
        "model": model,
        "prompt": prompt,
        "stream": False,
        "options": {
            "temperature": temperature,
        }
    }

    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(url, json=payload, timeout=aiohttp.ClientTimeout(total=90)) as resp:
                if resp.status != 200:
                    raise LLMProviderError(f"Ollama returned status {resp.status}")

                data = await resp.json()
                response_text = data.get("response", "").strip()

                if not response_text:
                    raise LLMProviderError("Empty response from Ollama")

                return response_text

    except TimeoutError:
        raise LLMProviderError("Ollama request timed out")
    except Exception as e:
        raise LLMProviderError(f"Ollama error: {e}") from e


async def get_cached_llm_response(prompt_hash: str) -> str | None:
    """Get cached LLM response from Redis if available"""
    from app.services.cache import cache_get
    cache_key = f"llm:cache:{prompt_hash}"
    return await cache_get(cache_key)


async def cache_llm_response(prompt_hash: str, response: str):
    """Cache LLM response in Redis with 1-hour TTL"""
    from app.services.cache import cache_set
    cache_key = f"llm:cache:{prompt_hash}"
    await cache_set(cache_key, response, ttl=3600)  # 1 hour


async def call_llm_cached(
    prompt: str,
    temperature: float = 0.2,
    max_tokens: int = 2048,
    use_cache: bool = True
) -> tuple[str, str, bool]:
    """
    Call LLM with caching support.

    Returns:
        tuple[str, str, bool]: (response, provider, from_cache)
    """
    import hashlib

    # Generate cache key from prompt
    prompt_hash = hashlib.sha256(prompt.encode()).hexdigest()[:16]

    # Try cache first
    if use_cache:
        cached = await get_cached_llm_response(prompt_hash)
        if cached:
            logger.info(f"✓ Cache hit for prompt hash {prompt_hash}")
            return cached, "cache", True

    # Call LLM with fallback
    response, provider = await call_llm_with_fallback(
        prompt=prompt,
        temperature=temperature,
        max_tokens=max_tokens
    )

    # Cache the response
    if use_cache:
        await cache_llm_response(prompt_hash, response)

    return response, provider, False


def local_extractive_rag(question: str, docs: list) -> tuple[str, list[dict]]:
    """
    Offline local extractive RAG fallback.
    Delegates to the advanced LocalTfidfSearch engine.
    """
    from app.services.local_engine import LocalTfidfSearch
    return LocalTfidfSearch.extractive_qa(question, docs)

