# Kokoro TTS sidecar for Revotize Bot

OpenAI-compatible wrapper around `kokoro-onnx` and Athena's Kokoro v1.0
weights (`bf_emma`, speed 1.0, `lang=en-gb`). No auth. No published ports.
Revotize Bot reaches it at `http://kokoro:8880` on the compose network.

Do not start this on CasaOS without Vik's go, and ping Charlie first: CasaOS
builds run through the Claude CLI, one session at a time.

## API

| Method | Path | Body / result |
| --- | --- | --- |
| `POST` | `/v1/audio/speech` | `{ model, input, voice, response_format: "wav", speed? }` → 24 kHz mono 16-bit WAV. Default voice `bf_emma`, default speed `1.0`. `chatterbox-turbo` is aliased to `kokoro`. 429 if a clip is already in flight. |
| `GET` | `/v1/audio/voices` | `{ "voices": [{ "id", "name" }, ...] }` from the mounted pack |
| `GET` | `/health` | Process up and `/models` weights readable |

## One-time weight copy (CasaOS)

Preferred: copy Athena's files into Revotize Bot's data dir so the sidecar
never touches Athena at runtime.

On the CasaOS host:

```sh
install -d -m 755 /DATA/AppData/revotize-bot/kokoro
install -m 644 /DATA/AppData/athena/kokoro/kokoro-v1.0.onnx /DATA/AppData/revotize-bot/kokoro/kokoro-v1.0.onnx
install -m 644 /DATA/AppData/athena/kokoro/voices-v1.0.bin /DATA/AppData/revotize-bot/kokoro/voices-v1.0.bin

sha256sum /DATA/AppData/revotize-bot/kokoro/kokoro-v1.0.onnx
# 7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5

sha256sum /DATA/AppData/revotize-bot/kokoro/voices-v1.0.bin
# bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
```

Do not bind-mount `/DATA/AppData/athena/kokoro` unless Charlie prefers
lockstep over isolation.

## Build and start (after Vik's go)

From this directory's parent (`deploy/revotize`):

```sh
docker compose -f compose.yaml -f compose.kokoro.yaml build kokoro
# After the first build, pin the image digest in compose.kokoro.yaml:
#   image: revotize-bot-kokoro:v1.0@sha256:<digest>
# Never run :latest.

docker compose -f compose.yaml -f compose.kokoro.yaml up -d kokoro
docker compose -f compose.yaml -f compose.kokoro.yaml ps
# From rb / dind: curl -sf http://kokoro:8880/health
```

Caps: 1.5 CPUs, `cpu_shares: 256`, 1500m RAM, `KOKORO_THREADS=2`. Adding
`kokoro` does not require recreating `dind`. If you do recreate `dind`, also
`--force-recreate rb` or rb keeps the old netns.

## Rollback

```sh
docker compose -f compose.yaml -f compose.kokoro.yaml stop kokoro
docker compose -f compose.yaml -f compose.kokoro.yaml rm -f kokoro
# Optional: rm -rf /DATA/AppData/revotize-bot/kokoro
```

Athena's `/DATA/AppData/athena/kokoro` is not touched. Leave `live.freeTalk`
true. Unset the Athena bot's `callSpeech` / `ttsProvider`, or delete that bot.

## Tests

```sh
python3 deploy/revotize/kokoro/test_server.py
```

No `kokoro-onnx` install required: the synth is mocked.
