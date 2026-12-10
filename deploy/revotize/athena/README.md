# Athena bot on Revotize Bot

Config only. Do not create this bot on the live instance until the Kokoro
sidecar is healthy and Vik says go. Do not change Revo or Pirate Analyst.

Create with `POST /api/bots`, then `PATCH /api/bots/<id>` using
[`bot.json`](bot.json). Persona text is in [`persona.md`](persona.md)
(instructions / soul) and the short `description` in `bot.json` (also sent on
a native Gemini Live fallback, which does not get `instructions`).

| Field | Value |
| --- | --- |
| name | Athena |
| title | Voice assistant |
| voice | `bf_emma` |
| speakReplies | true |
| callSpeech | `own-voice` |
| ttsProvider | `{ provider: "chatterbox", baseUrl: "http://kokoro:8880", model: "kokoro" }` |
| liveVoice | unset |
| voicePlaybackRate | unset (playback 1.0; Kokoro speed is 1.0 in the sidecar) |
| engine | `openai-compat`, same as Revo (`qwen/qwen3-next-80b-a3b-instruct` / `z-ai/glm-5.2`) |

Typed chat uses `speakReplies` plus this bot's TTS override. Live calls use
verbatim: Gemini hears, the bot's own model replies, Kokoro speaks. Other bots
keep the app-wide `live.freeTalk` behaviour.

Not a Gemini-native Live bot: that mouth would not be `bf_emma`.
