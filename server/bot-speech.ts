import { z } from "zod";

import { BOT_CALL_SPEECH, BOT_TTS_PROVIDERS, type BotCallSpeech, type BotTtsProvider } from "../packages/phone-protocol/src/bot-speech.ts";

const callSpeechSchema = z.enum(BOT_CALL_SPEECH);
const ttsProviderSchema = z.object({
  provider: z.enum(BOT_TTS_PROVIDERS),
  baseUrl: z.string().trim().max(2048)
    .refine((value) => !value || /^https?:\/\//i.test(value), "the Chatterbox server address must start with http:// or https://")
    .optional(),
  model: z.string().trim().max(200).optional(),
}).strict();

export type ParseResult<T> = { ok: true; value: T | undefined } | { ok: false; error: string };

export function parseCallSpeech(value: unknown): ParseResult<BotCallSpeech> {
  if (value === null || value === "") return { ok: true, value: undefined };
  const parsed = callSpeechSchema.safeParse(value);
  if (!parsed.success) return { ok: false, error: "callSpeech must be gemini-live, own-voice, or empty" };
  return { ok: true, value: parsed.data };
}

export function parseBotTtsProvider(value: unknown): ParseResult<BotTtsProvider> {
  if (value === null) return { ok: true, value: undefined };
  const parsed = ttsProviderSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue?.message === "the Chatterbox server address must start with http:// or https://"
      ? issue.message
      : "ttsProvider must be { provider, baseUrl?, model? } or null" };
  }
  if (parsed.data.provider === "chatterbox" && !parsed.data.baseUrl) {
    return { ok: false, error: "ttsProvider.baseUrl is required for chatterbox" };
  }
  const out: BotTtsProvider = { provider: parsed.data.provider };
  if (parsed.data.baseUrl) out.baseUrl = parsed.data.baseUrl;
  if (parsed.data.model) out.model = parsed.data.model;
  return { ok: true, value: out };
}
