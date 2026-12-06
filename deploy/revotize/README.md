# Revotize Bot on CasaOS

A separate instance of this fork, run with Docker Compose on the CasaOS host and
reached over the tailnet at `https://revotize.taild9d81d.ts.net:8443`.

```
browser ── HTTPS ──▶ tailscale serve :8443 ──▶ 127.0.0.1:8096 ──▶ caddy :80 ──▶ unix sockets ──▶ rb (openmausbot)
```

| File | Purpose |
| --- | --- |
| `compose.yaml` | Services `rb` (the bot) and `caddy` (the edge), plus volumes |
| `compose.kokoro.yaml` | Optional Kokoro sidecar (`kokoro`). No published ports. Off until Vik says go. |
| `kokoro/` | Sidecar image and the one-time weight-copy steps |
| `athena/` | Athena bot seed (create after the sidecar is healthy) |
| `Caddyfile` | Edge config: webhooks, trusted-HTTPS rule, security headers |
| `image/Dockerfile` | Upstream `openmausbot` image with this fork's build swapped in |

## 1. Build the artifacts

From the repository root:

```sh
pnpm install
pnpm build:server && pnpm exec vite build
tar czf deploy/revotize/image/artifacts.tgz dist dist-server
cp NOTICE LICENSE deploy/revotize/image/
```

`artifacts.tgz`, `NOTICE` and `LICENSE` under `image/` are build inputs and are
git-ignored. The Dockerfile replaces `/app/dist` and `/app/dist-server` in the
base image with the contents of the archive.

## 2. Secrets

Create `deploy/revotize/secrets.env` on the host only (git-ignored, never
commit or print it). Required keys:

| Key | Used for |
| --- | --- |
| `OPENAI_COMPAT_API_KEY` | OpenRouter API key for the `openai-compat` engine |
| `OMB_ALERTS_INGEST_TOKEN` | Bearer token required by the alerts ingest endpoint |

## 3. Settings in `compose.yaml`

`rb`:

| Variable | Value | Meaning |
| --- | --- | --- |
| `OMB_PORT` / `OMB_WEBHOOK_PORT` | `8799` / `8800` | Loopback ports inside the container (health check uses 8799) |
| `OMB_TUNNEL_SOCKET` / `OMB_WEBHOOK_SOCKET` | `/run/openmausbot/http.sock`, `hooks.sock` | Sockets Caddy proxies to, on the shared tmpfs `edge` volume |
| `OMB_SERVER_NAME` | `revotize-bot` | Instance name |
| `OMB_PUBLIC_URL` / `OMB_WEBHOOK_PUBLIC_URL` | `https://revotize.taild9d81d.ts.net:8443` | Public origin used in links and webhook URLs |
| `OPENAI_COMPAT_URL` | `https://openrouter.ai/api/v1` | OpenRouter |
| `OPENAI_COMPAT_MODEL` | `qwen/qwen3-next-80b-a3b-instruct` | Primary model |
| `OPENAI_COMPAT_FALLBACK_MODELS` | `z-ai/glm-5.2` | Fallback when the primary fails |
| `OMB_DEFAULT_ENGINE` | `openai-compat` | New threads use OpenRouter |
| `OMB_TELEMETRY` / `OMB_DAILY_CHECKIN` | `0` | Off |
| `OMB_OFF_THE_GRID` | `1` | Nothing about usage or bug reports goes to upstream OpenMausBot services |
| `OMB_CSP` | unset | Content-Security-Policy of the app's pages. Unset keeps the built-in policy (`server/content-security-policy.ts`); a value replaces it whole; `off` sends only `frame-ancestors 'none'` |

`caddy`:

| Variable | Value | Meaning |
| --- | --- | --- |
| `OMB_HTTPS_HOST` | `revotize.taild9d81d.ts.net` | Host that is treated as HTTPS |
| `OMB_TRUSTED_PROXY_CIDRS` | `0.0.0.0/0 ::/0` | Peers allowed to claim HTTPS; safe only because Caddy publishes on `127.0.0.1:8096` alone |

## 4. Start

```sh
cd deploy/revotize
docker compose up -d --build
docker compose ps        # rb should become healthy
```

The Kokoro sidecar is **not** in the default compose file. After Vik's go, and after pinging Charlie (CasaOS builds run through the Claude CLI, one session at a time), follow [`kokoro/README.md`](kokoro/README.md) to copy Athena's weights, then:

```sh
docker compose -f compose.yaml -f compose.kokoro.yaml up -d --build kokoro
```

Do not publish ports. `rb` reaches it at `http://kokoro:8880`. Then create the Athena bot from [`athena/bot.json`](athena/bot.json). Leave `live.freeTalk` on so Revo and Pirate Analyst stay native Gemini Live.

## 5. Expose on the tailnet

On the host:

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:8096
```

Tailscale terminates TLS, so Caddy listens on plain HTTP and the
`Strict-Transport-Security` header it adds reaches browsers over HTTPS only.

## 6. Pair a browser

Open the public URL, then on the host:

```sh
docker exec revotize-bot-rb-1 openmausbot pair
```

and enter the code it prints.

## Security headers

Caddy sets `X-Content-Type-Options`, `Strict-Transport-Security`,
`Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`,
`Cross-Origin-Resource-Policy: same-origin` and
`X-Permitted-Cross-Domain-Policies: none` on every response. The app sends its
own `X-Frame-Options`, `Referrer-Policy` and Content-Security-Policy (`OMB_CSP`),
so the edge leaves those alone. `Cross-Origin-Embedder-Policy` is deliberately
not set: it would block cross-origin images and frames.
