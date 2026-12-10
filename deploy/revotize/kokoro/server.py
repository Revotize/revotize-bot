#!/usr/bin/env python3
"""OpenAI-compatible Kokoro TTS sidecar. No auth: docker-network only."""

from __future__ import annotations

import json
import os
import struct
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from typing import Protocol

DEFAULT_VOICE = os.environ.get("DEFAULT_VOICE", "bf_emma")
DEFAULT_SPEED = 1.0
LANG = "en-gb"
SAMPLE_RATE = 24_000
LISTEN_HOST = os.environ.get("KOKORO_HOST", "0.0.0.0")
LISTEN_PORT = int(os.environ.get("KOKORO_PORT", "8880"))
MODEL_PATH = os.environ.get("KOKORO_MODEL", "/models/kokoro-v1.0.onnx")
VOICES_PATH = os.environ.get("KOKORO_VOICES", "/models/voices-v1.0.bin")
KOKORO_THREADS = int(os.environ.get("KOKORO_THREADS", "2"))
ALIASED_MODELS = {"", "kokoro", "chatterbox-turbo", "chatterbox-multilingual"}


class Synth(Protocol):
    def voices(self) -> list[str]: ...
    def create(self, text: str, voice: str, speed: float) -> bytes: ...


def pcm16_wav(pcm: bytes, sample_rate: int = SAMPLE_RATE) -> bytes:
    buf = BytesIO()
    with wave.open(buf, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)
    return buf.getvalue()


def float_pcm16(samples) -> bytes:
    out = bytearray()
    for value in samples:
        clipped = max(-1.0, min(1.0, float(value)))
        out.extend(struct.pack("<h", int(clipped * 32767.0)))
    return bytes(out)


def session_options():
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = KOKORO_THREADS
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return opts


class KokoroSynth:
    def __init__(self, model_path: str, voices_path: str):
        import onnxruntime as ort
        from kokoro_onnx import Kokoro

        orig = ort.InferenceSession

        def pinned(path, *args, **kwargs):
            kwargs["sess_options"] = session_options()
            kwargs["providers"] = ["CPUExecutionProvider"]
            return orig(path, *args, **kwargs)

        ort.InferenceSession = pinned  # type: ignore[method-assign]
        try:
            self._kokoro = Kokoro(model_path, voices_path)
        finally:
            ort.InferenceSession = orig  # type: ignore[method-assign]

    def voices(self) -> list[str]:
        pack = getattr(self._kokoro, "voices", None)
        if callable(pack):
            pack = pack()
        if pack is None:
            getter = getattr(self._kokoro, "get_voices", None)
            pack = getter() if callable(getter) else None
        if isinstance(pack, dict):
            return sorted(pack.keys())
        if pack:
            return sorted(str(name) for name in pack)
        return [DEFAULT_VOICE]

    def create(self, text: str, voice: str, speed: float) -> bytes:
        samples, rate = self._kokoro.create(text, voice=voice, speed=speed, lang=LANG)
        pcm = samples.tobytes() if getattr(samples, "dtype", None) is not None and str(samples.dtype) == "int16" else float_pcm16(samples)
        return pcm16_wav(pcm, int(rate) or SAMPLE_RATE)


def weights_readable(model_path: str = MODEL_PATH, voices_path: str = VOICES_PATH) -> bool:
    try:
        return os.path.isfile(model_path) and os.access(model_path, os.R_OK) and os.path.isfile(voices_path) and os.access(voices_path, os.R_OK)
    except OSError:
        return False


def json_bytes(payload: object) -> bytes:
    return json.dumps(payload, separators=(",", ":")).encode("utf-8")


def parse_speed(raw: object) -> float | str:
    if raw is None or raw == "":
        return DEFAULT_SPEED
    try:
        speed = float(raw)
    except (TypeError, ValueError):
        return "speed must be a number"
    if speed <= 0 or speed > 4:
        return "speed must be between 0 and 4"
    return speed


class Handler(BaseHTTPRequestHandler):
    synth: Synth
    busy: threading.Lock
    weights_ok = staticmethod(weights_readable)

    def log_message(self, format: str, *args: object) -> None:
        return

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, status: int, payload: object) -> None:
        self._send(status, json_bytes(payload), "application/json")

    def _read_json(self) -> object | None:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 64_000:
            self._json(413, {"error": {"message": "request too large"}})
            return None
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._json(400, {"error": {"message": "body must be JSON"}})
            return None

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/health":
            if self.weights_ok():
                self._json(200, {"ok": True})
            else:
                self._json(503, {"ok": False, "error": "weights not readable"})
            return
        if path in ("/v1/audio/voices", "/audio/voices"):
            voices = [{"id": name, "name": name} for name in self.synth.voices()]
            self._json(200, {"voices": voices})
            return
        self._json(404, {"error": {"message": "not found"}})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path not in ("/v1/audio/speech", "/audio/speech"):
            self._json(404, {"error": {"message": "not found"}})
            return
        body = self._read_json()
        if body is None:
            return
        if not isinstance(body, dict):
            self._json(400, {"error": {"message": "body must be a JSON object"}})
            return
        text = body.get("input")
        if not isinstance(text, str) or not text.strip():
            self._json(400, {"error": {"message": "input is required"}})
            return
        model = str(body.get("model") or "kokoro").strip()
        if model.lower() not in ALIASED_MODELS:
            self._json(400, {"error": {"message": f"unknown model {model}; use kokoro"}})
            return
        fmt = str(body.get("response_format") or "wav").strip().lower()
        if fmt and fmt != "wav":
            self._json(400, {"error": {"message": "response_format must be wav"}})
            return
        voice = str(body.get("voice") or DEFAULT_VOICE).strip() or DEFAULT_VOICE
        speed = parse_speed(body.get("speed"))
        if isinstance(speed, str):
            self._json(400, {"error": {"message": speed}})
            return
        known = self.synth.voices()
        if known and voice not in known:
            self._json(400, {"error": {"message": f"unknown voice {voice}"}})
            return
        if not self.busy.acquire(blocking=False):
            self.send_response(429)
            self.send_header("Content-Type", "application/json")
            self.send_header("Retry-After", "1")
            payload = json_bytes({"error": {"message": "server busy: a clip is already in flight"}})
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        try:
            wav = self.synth.create(text.strip(), voice, speed)
        except Exception as exc:
            self._json(500, {"error": {"message": str(exc)}})
            return
        finally:
            self.busy.release()
        self._send(200, wav, "audio/wav")


def make_handler(synth: Synth, busy: threading.Lock | None = None, weights_ok=None) -> type[Handler]:
    lock = busy or threading.Lock()

    class Bound(Handler):
        pass

    Bound.synth = synth
    Bound.busy = lock
    Bound.weights_ok = staticmethod(weights_ok or weights_readable)
    return Bound


def serve(synth: Synth, host: str = LISTEN_HOST, port: int = LISTEN_PORT, weights_ok=None) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), make_handler(synth, weights_ok=weights_ok))


def main() -> None:
    if not weights_readable():
        raise SystemExit(f"Kokoro weights not readable at {MODEL_PATH} and {VOICES_PATH}")
    synth = KokoroSynth(MODEL_PATH, VOICES_PATH)
    httpd = serve(synth)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
