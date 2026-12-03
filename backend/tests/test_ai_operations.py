"""Operating the AI layer: the in-process cache that stands in for Redis, Ask answering through the full provider
chain with honest citations, and the admin status endpoint."""
import asyncio
import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import rag
from app.services import cache, llm

PASSWORD = "Tr0ub4dor&3-horse-Staple"


@pytest.fixture(scope="module")
def client():
    from app.limiter import limiter

    limiter.enabled = False
    with TestClient(app) as c:
        yield c


def _login(client, email: str) -> dict:
    tok = client.post("/api/auth/login", json={"email": email, "password": PASSWORD}).json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def headers(client):
    email = f"{uuid.uuid4().hex[:10]}@example.com"
    assert client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": "Op"}).status_code == 201
    return _login(client, email)


@pytest.fixture(scope="module")
def admin(client):
    from app.database import SessionLocal
    from app.models.auth import User, UserRole

    email = f"admin-{uuid.uuid4().hex[:8]}@example.com"
    assert client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": "Admin"}).status_code == 201
    db = SessionLocal()
    try:
        db.query(User).filter(User.email == email).update({"role": UserRole.ADMIN})
        db.commit()
    finally:
        db.close()
    return _login(client, email)


@pytest.fixture(autouse=True)
def _clean_state():
    cache.local_cache.clear()
    llm._cooldown_until.clear()
    llm._provider_stats.clear()
    yield
    llm._cooldown_until.clear()
    llm._provider_stats.clear()


def test_local_cache_expires_evicts_and_counts(monkeypatch):
    c = cache.LocalTTLCache(max_entries=2)
    c.set("a", "1", ttl=60)
    c.set("b", "2", ttl=60)
    assert c.get("a") == "1"          # touch a, so b is now the least recently used
    c.set("c", "3", ttl=60)
    assert c.get("b") is None and c.get("a") == "1" and c.get("c") == "3"

    c.set("old", "x", ttl=-1)         # already expired; adding it evicts "a", the least recently used
    assert c.get("old") is None       # and reading it removes it
    s = c.stats()
    assert s["hits"] == 3 and s["misses"] == 2 and s["entries"] == 1


def test_llm_cache_works_without_redis(monkeypatch):
    """Every demo guest uploads the same sample invoices, so a repeat prompt must not cost another provider call."""
    calls = []

    async def provider(prompt, temperature, max_tokens):
        calls.append(prompt)
        return "answer", "primary:test-model"

    monkeypatch.setattr(llm, "call_llm_with_fallback", provider)
    assert cache.cache_backend() == "in-process"

    first = asyncio.run(llm.call_llm_cached("same prompt"))
    second = asyncio.run(llm.call_llm_cached("same prompt"))
    assert first == ("answer", "primary:test-model", False)
    assert second == ("answer", "cache", True)
    assert calls == ["same prompt"]


def _doc(i, name, text):
    return SimpleNamespace(id=f"00000000-0000-0000-0000-00000000000{i}", filename=name, ocr_text=text)


def test_citations_are_kept_only_for_documents_in_the_question():
    docs = [_doc(1, "a.pdf", "Total due: 1,161.72 USD"), _doc(2, "b.pdf", "Payment terms: net 30")]
    raw = [
        {"document_id": docs[0].id, "quote": "Total due: 1,161.72 USD", "field_key": 7},
        {"document_id": "made-up-id", "filename": "b.pdf", "quote": "net 30"},       # bad id, known filename
        {"document_id": "made-up-id", "filename": "secret.pdf", "quote": "anything"},  # invented document: dropped
        {"document_id": docs[1].id, "quote": "Payment terms: due on receipt"},       # not in the text
        "not a dict",
    ]
    out = rag._resolve_citations(raw, docs)
    assert [c["filename"] for c in out] == ["a.pdf", "b.pdf", "b.pdf"]
    assert [c["verified"] for c in out] == [True, True, False]
    assert out[0]["field_key"] == "7" and out[1]["document_id"] == docs[1].id


def test_ask_uses_groq_when_gemini_is_rate_limited(monkeypatch):
    docs = [_doc(1, "a.pdf", "Total due: 1,161.72 USD")]

    async def chain(prompt, temperature, max_tokens):
        return ('{"answer": "The total is 1,161.72 USD.", "citations": [{"document_id": "%s", '
                '"quote": "Total due: 1,161.72 USD"}]}' % docs[0].id), "secondary_groq:openai/gpt-oss-120b"

    monkeypatch.setattr(llm, "call_llm_with_fallback", chain)
    monkeypatch.setattr(rag.settings, "GROQ_API_KEY", "test-key")
    answer, citations, by = asyncio.run(rag._answer("What is the total?", docs, "prompt"))
    assert answer == "The total is 1,161.72 USD." and by == "secondary_groq:openai/gpt-oss-120b"
    assert rag._resolve_citations(citations, docs)[0]["verified"] is True


def test_ask_falls_back_to_the_local_engine_when_no_provider_answers(monkeypatch):
    docs = [_doc(1, "a.pdf", "Total due: 1,161.72 USD")]

    async def chain(prompt, temperature, max_tokens):
        raise llm.LLMError("All LLM providers exhausted")

    monkeypatch.setattr(llm, "call_llm_with_fallback", chain)
    monkeypatch.setattr(rag.settings, "GROQ_API_KEY", "test-key")
    monkeypatch.setattr(rag, "_ai_configured", lambda: True)
    monkeypatch.setattr(llm, "local_extractive_rag", lambda q, d: ("local answer", []))
    assert asyncio.run(rag._answer("q", docs, "prompt")) == ("local answer", [], rag.LOCAL_ANSWERER)


def test_ai_status_is_admin_only_and_reports_the_live_state(client, admin, headers):
    assert client.get("/api/admin/ai-status", headers=headers).status_code == 403

    llm._record("groq")
    llm._record("gemini", RuntimeError("429 RESOURCE_EXHAUSTED. Quota exceeded.\nlong details"))
    llm.start_cooldown("gemini", "429 RESOURCE_EXHAUSTED. Please retry in 45s.")

    r = client.get("/api/admin/ai-status", headers=admin)
    assert r.status_code == 200
    body = r.json()
    gemini, groq = body["providers"]["gemini"], body["providers"]["groq"]
    assert 40 <= gemini["cooling_down_seconds"] <= 45
    assert gemini["failed"] == 1 and gemini["last_error"]["message"] == "429 RESOURCE_EXHAUSTED. Quota exceeded."
    assert groq["ok"] == 1 and groq["last_ok_at"]
    assert body["cache"]["backend"] == "in-process"
    assert "key" not in str(body).lower().replace("api_key", "")  # no secrets, not even a hint of one
