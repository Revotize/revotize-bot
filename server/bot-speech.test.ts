import { describe, expect, it } from "vitest";

import { verbatimCallSpeech } from "../packages/phone-protocol/src/bot-speech.ts";
import { parseBotTtsProvider, parseCallSpeech } from "./bot-speech.ts";

describe("parseCallSpeech", () => {
  it("saves gemini-live and own-voice, and treats empty as unset", () => {
    expect(parseCallSpeech("own-voice")).toEqual({ ok: true, value: "own-voice" });
    expect(parseCallSpeech("gemini-live")).toEqual({ ok: true, value: "gemini-live" });
    expect(parseCallSpeech(null)).toEqual({ ok: true, value: undefined });
    expect(parseCallSpeech("")).toEqual({ ok: true, value: undefined });
    expect(parseCallSpeech("free-talk").ok).toBe(false);
  });
});

describe("parseBotTtsProvider", () => {
  it("saves a Chatterbox server, requires its address, and clears with null", () => {
    expect(parseBotTtsProvider(null)).toEqual({ ok: true, value: undefined });
    expect(parseBotTtsProvider({ provider: "gemini" })).toEqual({ ok: true, value: { provider: "gemini" } });
    expect(parseBotTtsProvider({ provider: "chatterbox", baseUrl: "http://kokoro:8880", model: "kokoro" })).toEqual({
      ok: true,
      value: { provider: "chatterbox", baseUrl: "http://kokoro:8880", model: "kokoro" },
    });
    expect(parseBotTtsProvider({ provider: "chatterbox" }).ok).toBe(false);
    expect(parseBotTtsProvider({ provider: "chatterbox", baseUrl: "kokoro:8880" }).ok).toBe(false);
  });
});

describe("verbatimCallSpeech", () => {
  it("lets own-voice win over free talk, and leaves unset bots on the app's switch", () => {
    expect(verbatimCallSpeech("own-voice", true)).toBe(true);
    expect(verbatimCallSpeech("own-voice", false)).toBe(true);
    expect(verbatimCallSpeech("gemini-live", false)).toBe(false);
    expect(verbatimCallSpeech("gemini-live", true)).toBe(false);
    expect(verbatimCallSpeech(undefined, true)).toBe(false);
    expect(verbatimCallSpeech(undefined, false)).toBe(true);
    expect(verbatimCallSpeech(undefined, undefined)).toBe(true);
  });
});
