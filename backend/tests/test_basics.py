from app.api.schemas import EchoCreate
from app.api.routes import SpeechIn, avatar_speech
from app.models.entities import User
from fastapi import Request
from pydantic import ValidationError
from uuid import uuid4

def test_valid_echo():
    item = EchoCreate(handle="my-echo", name="My ECHO")
    assert item.is_public is False

def test_speech_voice_is_limited_to_supported_synthetic_voices():
    assert SpeechIn(text="Hello", voice="af_heart").voice == "af_heart"
    assert SpeechIn(text="Hello", voice="en-gb").voice == "en-gb"
    try:
        SpeechIn(text="Hello", voice="custom")
    except ValidationError:
        pass
    else:
        raise AssertionError("Unsupported voice should be rejected")
    try:
        SpeechIn(text="   ")
    except ValidationError:
        pass
    else:
        raise AssertionError("Blank speech should be rejected")

def test_speech_endpoint_returns_generated_audio(monkeypatch):
    import app.api.routes as routes

    monkeypatch.setattr(routes, "limit", lambda *args: None)
    monkeypatch.setattr(routes, "synthesize_speech", lambda text, voice: b"RIFFtest")
    request = Request({
        "type": "http",
        "method": "POST",
        "path": "/api/v1/avatar/speech",
        "headers": [],
        "client": ("127.0.0.1", 1234),
    })
    user = User(id=uuid4(), email="avatar@example.com", name="Avatar", password_hash="unused")

    response = avatar_speech(SpeechIn(text="Hello"), request, user)

    assert response.media_type == "audio/wav"
    assert response.body == b"RIFFtest"


def test_local_voice_transcription_returns_recognized_text(monkeypatch):
    import app.api.routes as routes
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from app.core.auth import current_user

    user = User(id=uuid4(), email="voice@example.com", name="Voice", password_hash="unused")
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[current_user] = lambda: user
    monkeypatch.setattr(routes, "limit", lambda *args: None)
    monkeypatch.setattr(routes, "transcribe_audio", lambda audio: "hello echo")

    with TestClient(app) as client:
        response = client.post(
            "/avatar/transcribe",
            files={"audio": ("voice.webm", b"captured audio", "audio/webm")},
        )

    assert response.status_code == 200
    assert response.json() == {"text": "hello echo"}
