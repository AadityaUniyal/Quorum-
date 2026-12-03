"""Providers retire models. Quorum must keep answering when that happens, and must not burn retries on errors
that can never succeed (a retired model or a rejected key)."""
import asyncio
from types import SimpleNamespace

import pytest

from app.services import llm


@pytest.fixture(autouse=True)
def _reset_overrides():
    llm._gemini_model_override = None
    llm._groq_model_override = None
    yield
    llm._gemini_model_override = None
    llm._groq_model_override = None


def test_picks_the_newest_stable_flash_model():
    served = [
        "models/gemini-2.0-flash-lite",
        "models/gemini-2.5-flash",
        "models/gemini-2.5-flash-preview-09-2025",
        "models/gemini-3.0-flash",
        "models/gemini-3.0-flash-001",
        "models/gemini-3.0-flash-lite",
        "models/gemini-3.0-pro",
        "models/gemini-embedding-001",
        "models/gemini-3.0-flash-tts",
    ]
    assert llm.pick_gemini_model(served) == "gemini-3.0-flash"


def test_falls_back_to_a_lite_or_preview_flash_when_nothing_stable_is_served():
    assert llm.pick_gemini_model(["models/gemini-9-flash-preview", "models/gemini-embedding-001"]) == "gemini-9-flash-preview"
    assert llm.pick_gemini_model(["models/gemini-embedding-001", "models/gemini-3.0-pro"]) is None


def test_picks_a_general_groq_chat_model():
    served = ["whisper-large-v3", "llama-guard-4-12b", "llama-3.1-8b-instant", "llama-3.3-70b-versatile", "qwen3-32b"]
    assert llm.pick_groq_model(served) == "llama-3.3-70b-versatile"
    assert llm.pick_groq_model(["whisper-large-v3", "openai/gpt-oss-120b"]) == "openai/gpt-oss-120b"
    assert llm.pick_groq_model(["whisper-large-v3"]) is None


def test_classifies_permanent_errors():
    retired = "404 NOT_FOUND. {'error': {'code': 404, 'message': 'models/gemini-1.5-flash is not found'}}"
    assert llm.is_permanent_error(retired) and llm.is_missing_model_error(retired)
    assert llm.is_permanent_error("400 INVALID_ARGUMENT API_KEY_INVALID") and not llm.is_missing_model_error("API_KEY_INVALID")
    assert not llm.is_permanent_error("503 UNAVAILABLE: model overloaded")
    assert not llm.is_permanent_error("429 RESOURCE_EXHAUSTED")


class _FakeModels:
    """A Gemini client whose configured model has been retired; only `served` answers."""

    def __init__(self, served):
        self.served = served
        self.called = []

    def generate_content(self, model, contents, config):
        self.called.append(model)
        if model not in self.served:
            raise RuntimeError(f"404 NOT_FOUND. models/{model} is not found for API version v1")
        return SimpleNamespace(text=f"answer from {model}")

    def list(self):
        return [SimpleNamespace(name=f"models/{m}", supported_actions=["generateContent"]) for m in self.served] + [
            SimpleNamespace(name="models/gemini-embedding-001", supported_actions=["embedContent"])
        ]


def test_switches_to_a_served_model_once_and_remembers_it(monkeypatch):
    monkeypatch.setattr(llm.settings, "LLM_MODEL", "gemini-2.0-flash")
    client = SimpleNamespace(models=_FakeModels(["gemini-2.5-flash", "gemini-2.5-flash-lite"]))

    assert llm.gemini_generate(client, "hi").text == "answer from gemini-2.5-flash"
    assert llm.active_gemini_model() == "gemini-2.5-flash"

    client.models.called.clear()
    llm.gemini_generate(client, "again")
    assert client.models.called == ["gemini-2.5-flash"]  # no second trip to the retired model


def test_other_errors_are_not_masked():
    class Broken(_FakeModels):
        def generate_content(self, model, contents, config):
            raise RuntimeError("400 INVALID_ARGUMENT API_KEY_INVALID")

    with pytest.raises(RuntimeError, match="API_KEY_INVALID"):
        llm.gemini_generate(SimpleNamespace(models=Broken(["gemini-2.5-flash"])), "hi")
    assert llm._gemini_model_override is None


def test_a_rejected_key_is_reported_once_not_retried(monkeypatch):
    calls = []

    class Rejecting(_FakeModels):
        def generate_content(self, model, contents, config):
            calls.append(model)
            raise RuntimeError("403 PERMISSION_DENIED: API key not valid")

    monkeypatch.setattr(llm, "_create_gemini_client", lambda: SimpleNamespace(models=Rejecting([])))
    with pytest.raises(llm.LLMConfigError):
        asyncio.run(llm.call_llm_with_retry("hi"))
    assert len(calls) == 1
