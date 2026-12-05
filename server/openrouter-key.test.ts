import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateImage, imageProviderKey } from "./image-generation.ts";
import { openRouterKey } from "./openrouter-key.ts";
import { createWebSearchRoute, webSearchReady } from "./routes/web-search.ts";

const ENV_NAMES = ["OPENROUTER_API_KEY", "OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_URL", "OMB_WEB_SEARCH"];
const OPENROUTER_COMPAT = { openaiCompat: { key: "sk-or-compat", url: "https://openrouter.ai/api/v1" } };

beforeEach(() => { for (const name of ENV_NAMES) vi.stubEnv(name, undefined); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("openRouterKey", () => {
  it("prefers the saved OpenRouter connection, then OPENROUTER_API_KEY", () => {
    expect(openRouterKey({ openrouter: { key: " sk-or-saved " }, ...OPENROUTER_COMPAT }, { OPENROUTER_API_KEY: "sk-or-env" })).toBe("sk-or-saved");
    expect(openRouterKey(OPENROUTER_COMPAT, { OPENROUTER_API_KEY: "sk-or-env" })).toBe("sk-or-env");
  });

  it("reuses the openai-compat key only when that instance talks to openrouter.ai", () => {
    expect(openRouterKey(OPENROUTER_COMPAT, {})).toBe("sk-or-compat");
    expect(openRouterKey({ openaiCompat: { key: "sk-or-compat" } }, {})).toBe("sk-or-compat");
    expect(openRouterKey({}, { OPENAI_COMPAT_API_KEY: "sk-env", OPENAI_COMPAT_URL: "https://openrouter.ai/api/v1/" })).toBe("sk-env");
    expect(openRouterKey({ openaiCompat: { key: "sk-local", url: "http://localhost:11434/v1" } }, {})).toBeUndefined();
    expect(openRouterKey({}, { OPENAI_COMPAT_API_KEY: "sk-groq", OPENAI_COMPAT_URL: "https://api.groq.com/openai/v1" })).toBeUndefined();
    expect(openRouterKey({ openaiCompat: { key: "k", url: "https://openrouter.ai.evil.test/v1" } }, {})).toBeUndefined();
    expect(openRouterKey({}, {})).toBeUndefined();
  });
});

describe("web_search with the openai-compat OpenRouter key", () => {
  it("is ready and sends that key", async () => {
    expect(webSearchReady(openRouterKey(OPENROUTER_COMPAT, {}), {})).toBe(true);
    expect(webSearchReady(openRouterKey({ openaiCompat: { key: "k", url: "https://api.groq.com/openai/v1" } }, {}), {})).toBe(false);
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok", annotations: [] } }] }), { status: 200 }));
    const route = createWebSearchRoute({ key: () => openRouterKey(OPENROUTER_COMPAT, {}), env: {}, fetchImpl });
    const json = vi.fn();
    const res = Object.assign(new EventEmitter(), { writableEnded: false }) as never;
    await route({ method: "POST", path: "/api/internal/web/search", res, json, botId: "bot-1", readBody: async () => ({ query: "q" }), folders: async () => ({ roots: [], vmWorkspace: null }) });
    expect(json.mock.calls[0]?.[1]).toBe(200);
    expect(new Headers(fetchImpl.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer sk-or-compat");
  });
});

describe("OpenRouter images with the openai-compat OpenRouter key", () => {
  it("uses it as the OpenRouter image key", async () => {
    expect(imageProviderKey(OPENROUTER_COMPAT, "openrouter")).toBe("sk-or-compat");
    expect(imageProviderKey({ openaiCompat: { key: "k", url: "http://localhost:8080/v1" } }, "openrouter")).toBe("");
    expect(imageProviderKey({ openrouter: { key: "sk-or-saved" }, ...OPENROUTER_COMPAT }, "openrouter")).toBe("sk-or-saved");
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: [{ b64_json: "x" }] }), { status: 200 }));
    await generateImage({ ...OPENROUTER_COMPAT, imageGen: { primary: { provider: "openrouter" } } }, { prompt: "owl" }, { fetchImpl }).catch(() => undefined);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe("https://openrouter.ai/api/v1/images");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer sk-or-compat");
  });
});
