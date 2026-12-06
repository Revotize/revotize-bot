/** Per-bot speech: how a Live call talks, and which TTS server reads replies. */

export const BOT_CALL_SPEECH = ["gemini-live", "own-voice"] as const;
export type BotCallSpeech = (typeof BOT_CALL_SPEECH)[number];

/** Same names as the app-wide TTS providers in `server/tts/config.ts`. */
export const BOT_TTS_PROVIDERS = [
  "elevenlabs",
  "fish",
  "system",
  "chatterbox",
  "xai",
  "gemini",
  "openai",
  "deepseek",
  "cartesia",
] as const;
export type BotTtsProviderName = (typeof BOT_TTS_PROVIDERS)[number];

/** This bot's own TTS server. Absent follows the installation's Voice settings. */
export interface BotTtsProvider {
  provider: BotTtsProviderName;
  baseUrl?: string;
  model?: string;
}

/** Whether a Gemini Live call should only hear and let the bot's read-aloud voice speak.
 * `own-voice` wins over the app-wide free-talk switch; unset bots keep that switch. */
export function verbatimCallSpeech(
  callSpeech: BotCallSpeech | undefined,
  freeTalk: boolean | undefined,
): boolean {
  if (callSpeech === "own-voice") return true;
  if (callSpeech === "gemini-live") return false;
  return freeTalk !== true;
}
