import asyncio
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException

from app.api.schemas import ChatRequest
from app.core import ai


def _reply_with_provider_error(monkeypatch, provider_error, status_code):
    def handler(request):
        assert request.url.path == "/v1/chat/completions"
        return httpx.Response(status_code, json={"error": provider_error})

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(ai.reply(echo, ChatRequest(message="Hello"), public=False))
    return error.value


def test_chat_explains_exhausted_provider_credits(monkeypatch):
    error = _reply_with_provider_error(
        monkeypatch,
        {"type": "insufficient_quota", "code": "credit_balance_exhausted"},
        429,
    )

    assert error.status_code == 503
    assert "run out of API credits" in error.detail


def test_chat_distinguishes_provider_rate_limit_from_exhausted_credits(monkeypatch):
    error = _reply_with_provider_error(
        monkeypatch,
        {"type": "rate_limit_error", "code": "rate_limit_exceeded"},
        429,
    )

    assert error.status_code == 503
    assert "temporarily rate-limited" in error.detail


def test_chat_system_message_discloses_unavailable_integrations():
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )
    messages = ai._messages_for(echo, ChatRequest(message="Hello"), public=False, additional_knowledge="")

    assert "no live email, calendar, reminder-notification, or visitor-inquiry integration" in messages[0]["content"]
    assert "ask which one" in messages[0]["content"]


def test_chat_uses_local_model_when_provider_credits_are_exhausted(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        if request.url.host == "provider.example":
            return httpx.Response(
                429,
                json={"error": {"type": "insufficient_quota", "code": "credit_balance_exhausted"}},
            )
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Hello from local ECHO."}}]},
        )

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="http://ollama:11434/v1",
        AI_LOCAL_FALLBACK_MODEL="qwen2.5:1.5b",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    response = asyncio.run(ai.reply(echo, ChatRequest(message="Hello"), public=False))

    assert response.reply == "Hello from local ECHO."
    assert len(requests) == 2
    assert requests[1].url.host == "ollama"
    assert requests[1].headers.get("authorization") is None
    assert requests[1].read().decode().find("qwen2.5:1.5b") >= 0


def test_chat_uses_local_model_when_primary_provider_is_unconfigured(monkeypatch):
    def handler(request):
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Local model is ready."}}]},
        )

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="http://ollama:11434/v1",
        AI_LOCAL_FALLBACK_MODEL="qwen2.5:1.5b",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    response = asyncio.run(ai.reply(echo, ChatRequest(message="Hello"), public=False))

    assert response.reply == "Local model is ready."


def test_explicit_local_engine_skips_primary_provider_and_keeps_echo_knowledge(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": "Local model is ready."}}]},
        )

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="http://ollama:11434/v1",
        AI_LOCAL_FALLBACK_MODEL="qwen2.5:1.5b",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="Owner-approved fact",
    )

    response = asyncio.run(ai.reply(
        echo,
        ChatRequest(message="Hello", engine="local"),
        public=False,
    ))

    assert response.reply == "Local model is ready."
    assert len(requests) == 1
    assert requests[0].url.host == "ollama"
    assert requests[0].headers.get("authorization") is None
    prompt = requests[0].read().decode()
    assert "Owner-approved fact" in prompt


def test_explicit_local_engine_does_not_fall_back_to_remote_provider(monkeypatch):
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="",
    ))

    async def unexpected_provider_call(*args, **kwargs):
        raise AssertionError("The remote provider must not be called in local mode.")

    monkeypatch.setattr(ai, "_complete", unexpected_provider_call)
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    with pytest.raises(HTTPException) as error:
        asyncio.run(ai.reply(
            echo,
            ChatRequest(message="Hello", engine="local"),
            public=False,
        ))

    assert error.value.status_code == 503
    assert "local ECHO model is not configured" in error.value.detail


def test_streaming_chat_yields_provider_tokens(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=(
                b'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'
                b'data: {"choices":[{"delta":{"content":" there."}}]}\n\n'
                b'data: [DONE]\n\n'
            ),
        )

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    async def collect():
        return [chunk async for chunk in ai.stream_reply(
            echo, ChatRequest(message="Hello"), public=False,
        )]

    assert asyncio.run(collect()) == ["Hello", " there."]
    assert requests[0].read()
    assert b'"stream":true' in requests[0].read()


def test_streaming_chat_reads_provider_error_before_local_fallback(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        if request.url.host == "provider.example":
            return httpx.Response(
                429,
                json={"error": {"type": "insufficient_quota", "code": "credit_balance_exhausted"}},
            )
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream"},
            content=b'data: {"choices":[{"delta":{"content":"Local reply."}}]}\n\ndata: [DONE]\n\n',
        )

    original_client = httpx.AsyncClient

    def client_factory(*args, **kwargs):
        return original_client(*args, transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai.httpx, "AsyncClient", client_factory)
    monkeypatch.setattr(ai, "settings", lambda: SimpleNamespace(
        AI_API_KEY="test-key",
        AI_BASE_URL="https://provider.example/v1",
        AI_MODEL="test-model",
        AI_LOCAL_FALLBACK_URL="http://ollama:11434/v1",
        AI_LOCAL_FALLBACK_MODEL="qwen2.5:1.5b",
    ))
    echo = SimpleNamespace(
        name="Test ECHO",
        personality="helpful",
        public_knowledge="",
        private_knowledge="",
    )

    async def collect():
        return [chunk async for chunk in ai.stream_reply(
            echo, ChatRequest(message="Hello"), public=False,
        )]

    assert asyncio.run(collect()) == ["Local reply."]
    assert [request.url.host for request in requests] == ["provider.example", "ollama"]
