#!/usr/bin/env python3
"""API-shape tests for the Kokoro sidecar, with a mocked synth."""

from __future__ import annotations

import json
import struct
import threading
import time
import unittest
from http.client import HTTPConnection
from io import BytesIO
import wave

from server import float_pcm16, pcm16_wav, serve, weights_readable


class FakeSynth:
    def __init__(self, voices: list[str] | None = None, delay: float = 0) -> None:
        self._voices = voices or ["bf_emma", "af_heart"]
        self.delay = delay
        self.calls: list[tuple[str, str, float]] = []

    def voices(self) -> list[str]:
        return list(self._voices)

    def create(self, text: str, voice: str, speed: float) -> bytes:
        if self.delay:
            time.sleep(self.delay)
        self.calls.append((text, voice, speed))
        pcm = float_pcm16([0.1, -0.1, 0.0])
        return pcm16_wav(pcm, 24000)


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.synth = FakeSynth()
        self.httpd = serve(self.synth, host="127.0.0.1", port=0, weights_ok=lambda: True)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        host, port = self.httpd.server_address[:2]
        self.conn_host = str(host)
        self.port = int(port)

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def request(self, method: str, path: str, body: object | None = None, headers: dict[str, str] | None = None) -> tuple[int, dict[str, str], bytes]:
        conn = HTTPConnection(self.conn_host, self.port, timeout=5)
        payload = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = {"Content-Type": "application/json"} if payload is not None else {}
        if headers:
            hdrs.update(headers)
        conn.request(method, path, body=payload, headers=hdrs)
        res = conn.getresponse()
        data = res.read()
        conn.close()
        return res.status, {k.lower(): v for k, v in res.getheaders()}, data

    def test_health_ok_when_weights_mocked_readable(self) -> None:
        status, _, data = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data), {"ok": True})

    def test_health_503_when_weights_missing(self) -> None:
        httpd = serve(self.synth, host="127.0.0.1", port=0, weights_ok=lambda: False)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        host, port = httpd.server_address[:2]
        try:
            conn = HTTPConnection(str(host), int(port), timeout=5)
            conn.request("GET", "/health")
            res = conn.getresponse()
            body = json.loads(res.read())
            conn.close()
            self.assertEqual(res.status, 503)
            self.assertEqual(body["ok"], False)
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_voices_list_from_pack(self) -> None:
        status, _, data = self.request("GET", "/v1/audio/voices")
        self.assertEqual(status, 200)
        body = json.loads(data)
        self.assertEqual(body["voices"][0], {"id": "bf_emma", "name": "bf_emma"})
        self.assertEqual([v["id"] for v in body["voices"]], ["bf_emma", "af_heart"])

    def test_speech_returns_24khz_wav_and_defaults(self) -> None:
        status, headers, data = self.request("POST", "/v1/audio/speech", {
            "model": "kokoro",
            "input": "Hello Vik",
            "voice": "bf_emma",
            "response_format": "wav",
        })
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "audio/wav")
        with wave.open(BytesIO(data), "rb") as wav:
            self.assertEqual(wav.getnchannels(), 1)
            self.assertEqual(wav.getsampwidth(), 2)
            self.assertEqual(wav.getframerate(), 24000)
        self.assertEqual(self.synth.calls, [("Hello Vik", "bf_emma", 1.0)])

    def test_speech_aliases_chatterbox_turbo_and_omitted_speed(self) -> None:
        status, _, _ = self.request("POST", "/v1/audio/speech", {
            "model": "chatterbox-turbo",
            "input": "Hey",
            "voice": "bf_emma",
            "response_format": "wav",
        })
        self.assertEqual(status, 200)
        self.assertEqual(self.synth.calls[-1], ("Hey", "bf_emma", 1.0))

    def test_speech_default_voice_is_bf_emma(self) -> None:
        status, _, _ = self.request("POST", "/v1/audio/speech", {"input": "Hi"})
        self.assertEqual(status, 200)
        self.assertEqual(self.synth.calls[-1][1], "bf_emma")

    def test_speech_rejects_unknown_voice_and_format(self) -> None:
        status, _, data = self.request("POST", "/v1/audio/speech", {
            "input": "Hi", "voice": "not_a_voice",
        })
        self.assertEqual(status, 400)
        self.assertIn("unknown voice", json.loads(data)["error"]["message"])
        status, _, data = self.request("POST", "/v1/audio/speech", {
            "input": "Hi", "voice": "bf_emma", "response_format": "mp3",
        })
        self.assertEqual(status, 400)
        self.assertIn("wav", json.loads(data)["error"]["message"])

    def test_speech_busy_returns_429(self) -> None:
        slow = FakeSynth(delay=0.3)
        httpd = serve(slow, host="127.0.0.1", port=0)
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()
        host, port = httpd.server_address[:2]
        try:
            started = threading.Event()

            def first() -> None:
                conn = HTTPConnection(str(host), int(port), timeout=5)
                conn.request("POST", "/v1/audio/speech", body=json.dumps({"input": "slow"}).encode(), headers={"Content-Type": "application/json"})
                started.set()
                conn.getresponse().read()
                conn.close()

            worker = threading.Thread(target=first)
            worker.start()
            self.assertTrue(started.wait(1))
            time.sleep(0.05)
            conn = HTTPConnection(str(host), int(port), timeout=5)
            conn.request("POST", "/v1/audio/speech", body=json.dumps({"input": "second"}).encode(), headers={"Content-Type": "application/json"})
            res = conn.getresponse()
            body = res.read()
            conn.close()
            self.assertEqual(res.status, 429)
            self.assertIn("busy", json.loads(body)["error"]["message"])
            worker.join(2)
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_pcm16_helper_and_wav_header(self) -> None:
        wav = pcm16_wav(struct.pack("<hh", 1, -1), 24000)
        self.assertTrue(wav.startswith(b"RIFF"))
        self.assertIn(b"WAVE", wav[:16])


class WeightsTests(unittest.TestCase):
    def test_missing_weights_are_not_readable(self) -> None:
        self.assertFalse(weights_readable("/no/such/model.onnx", "/no/such/voices.bin"))


if __name__ == "__main__":
    unittest.main()
