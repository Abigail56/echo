import io
import json
import wave
from functools import lru_cache
from pathlib import Path

VOICE_MODEL_DIR = Path("/opt/echo/voice-models")
KOKORO_MODEL_PATH = VOICE_MODEL_DIR / "kokoro-v1.0.int8.onnx"
KOKORO_VOICES_PATH = VOICE_MODEL_DIR / "voices-v1.0.bin"
VOSK_MODEL_PATH = VOICE_MODEL_DIR / "vosk-model-small-en-us-0.15"
SAMPLE_RATE = 16_000
MAX_RECORDING_SECONDS = 30

VOICE_CONFIG = {
    "af_heart": ("af_heart", "en-us"),
    "af_bella": ("af_bella", "en-us"),
    "am_michael": ("am_michael", "en-us"),
    "bf_emma": ("bf_emma", "en-gb"),
    "en-us": ("af_heart", "en-us"),
    "en-gb": ("bf_emma", "en-gb"),
    "en-sc": ("bf_emma", "en-gb"),
}


@lru_cache(maxsize=1)
def _kokoro_engine():
    if not KOKORO_MODEL_PATH.is_file() or not KOKORO_VOICES_PATH.is_file():
        raise FileNotFoundError("Local neural voice model files are missing.")
    from kokoro_onnx import Kokoro

    return Kokoro(str(KOKORO_MODEL_PATH), str(KOKORO_VOICES_PATH))


@lru_cache(maxsize=1)
def _vosk_model():
    if not VOSK_MODEL_PATH.is_dir():
        raise FileNotFoundError("Local speech-recognition model files are missing.")
    import vosk

    vosk.SetLogLevel(-1)
    return vosk.Model(str(VOSK_MODEL_PATH))


def synthesize_speech(text: str, voice: str) -> bytes:
    import soundfile

    selected_voice, language = VOICE_CONFIG[voice]
    samples, sample_rate = _kokoro_engine().create(
        text,
        voice=selected_voice,
        speed=0.95,
        lang=language,
    )
    output = io.BytesIO()
    soundfile.write(output, samples, sample_rate, format="WAV", subtype="PCM_16")
    return output.getvalue()


def _extract_pcm(audio: bytes) -> bytes:
    try:
        with wave.open(io.BytesIO(audio), "rb") as recording:
            if (
                recording.getnchannels() != 1
                or recording.getframerate() != SAMPLE_RATE
                or recording.getsampwidth() != 2
                or recording.getcomptype() != "NONE"
            ):
                raise ValueError("Voice audio must be mono 16 kHz PCM. Please record again.")
            if recording.getnframes() > MAX_RECORDING_SECONDS * SAMPLE_RATE:
                raise ValueError("Keep voice recordings to 30 seconds or less.")
            pcm = recording.readframes(recording.getnframes())
    except (EOFError, OSError, wave.Error) as exc:
        raise ValueError("The voice recording is not a valid WAV file. Please record again.") from exc
    if not pcm:
        raise ValueError("No audio was captured. Try again or type your question.")
    if len(pcm) > MAX_RECORDING_SECONDS * SAMPLE_RATE * 2:
        raise ValueError("Keep voice recordings to 30 seconds or less.")
    return pcm


def transcribe_audio(audio: bytes) -> str:
    from vosk import KaldiRecognizer

    pcm = _extract_pcm(audio)
    recognizer = KaldiRecognizer(_vosk_model(), SAMPLE_RATE)
    recognizer.AcceptWaveform(pcm)
    result = json.loads(recognizer.FinalResult())
    return result.get("text", "").strip()
