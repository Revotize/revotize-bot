# Pin by digest. Never run :latest.
FROM python:3.12.12-slim-bookworm@sha256:593bd06efe90efa80dc4eee3948be7c0fde4134606dd40d8dd8dbcade98e669c

RUN apt-get update \
  && apt-get install -y --no-install-recommends espeak-ng \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY server.py .

ENV KOKORO_MODEL=/models/kokoro-v1.0.onnx \
    KOKORO_VOICES=/models/voices-v1.0.bin \
    KOKORO_THREADS=2 \
    DEFAULT_VOICE=bf_emma \
    KOKORO_HOST=0.0.0.0 \
    KOKORO_PORT=8880 \
    PYTHONUNBUFFERED=1

EXPOSE 8880
USER nobody
CMD ["python", "-u", "server.py"]
