FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl espeak-ng unzip && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --timeout=120 --retries=8 --no-cache-dir -r requirements.txt
RUN mkdir -p /opt/echo/voice-models \
    && curl -fsSL --retry 4 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.int8.onnx -o /opt/echo/voice-models/kokoro-v1.0.int8.onnx \
    && echo "ae315a79b623f244700e4afb9246c46a26066782e049ba174bf3ba433970ee9c  /opt/echo/voice-models/kokoro-v1.0.int8.onnx" | sha256sum -c - \
    && curl -fsSL --retry 4 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin -o /opt/echo/voice-models/voices-v1.0.bin \
    && echo "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d  /opt/echo/voice-models/voices-v1.0.bin" | sha256sum -c - \
    && curl -fsSL --retry 4 https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip -o /tmp/vosk-model-small-en-us-0.15.zip \
    && echo "30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498  /tmp/vosk-model-small-en-us-0.15.zip" | sha256sum -c - \
    && unzip -q /tmp/vosk-model-small-en-us-0.15.zip -d /opt/echo/voice-models \
    && rm /tmp/vosk-model-small-en-us-0.15.zip
COPY . .
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000"]
