import io
import json
import sys
import wave
from types import SimpleNamespace

import numpy as np

from app.services import local_voice


def test_synthesize_speech_returns_pcm_wav(monkeypatch):
    class FakeKokoro:
        def create(self, text, *, voice, speed, lang):
            assert text == "Hello ECHO."
            assert voice == "af_heart"
            assert speed < 1
            assert lang == "en-us"
            return np.array([0.0, 0.1, -0.1], dtype=np.float32), 24_000

    monkeypatch.setattr(local_voice, "_kokoro_engine", lambda: FakeKokoro())

    with wave.open(io.BytesIO(local_voice.synthesize_speech("Hello ECHO.", "af_heart"))) as audio:
        assert audio.getframerate() == 24_000
        assert audio.getnchannels() == 1
        assert audio.getsampwidth() == 2
        assert audio.getnframes() == 3


def test_transcribe_audio_uses_local_vosk_model(monkeypatch):
    class FakeRecognizer:
        def __init__(self, model, sample_rate):
            assert model == "local-vosk-model"
            assert sample_rate == 16_000

        def AcceptWaveform(self, pcm):
            assert pcm == b"\x00\x00"

        def FinalResult(self):
            return json.dumps({"text": "hello echo"})

    monkeypatch.setattr(local_voice, "_extract_pcm", lambda _audio: b"\x00\x00")
    monkeypatch.setattr(local_voice, "_vosk_model", lambda: "local-vosk-model")
    monkeypatch.setitem(sys.modules, "vosk", SimpleNamespace(KaldiRecognizer=FakeRecognizer))

    assert local_voice.transcribe_audio(b"webm audio") == "hello echo"


def test_recording_to_pcm_rejects_audio_longer_than_thirty_seconds():
    recording = io.BytesIO()
    with wave.open(recording, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(local_voice.SAMPLE_RATE)
        audio.writeframes(b"\x00\x00" * (local_voice.MAX_RECORDING_SECONDS * local_voice.SAMPLE_RATE + 1))

    try:
        local_voice._extract_pcm(recording.getvalue())
    except ValueError as exc:
        assert "30 seconds" in str(exc)
    else:
        raise AssertionError("Long recordings should be rejected.")
