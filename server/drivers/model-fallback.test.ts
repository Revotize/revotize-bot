import { afterEach, describe, expect, it, vi } from "vitest";

import { recordEvents } from "../testing/events.ts";
import { fallsBackOn, modelList, sendWithFallback } from "./model-fallback.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";

const answer = (status: number) => ({ ok: status < 400, status, body: { cancel: vi.fn(async () => {}) } });

describe("sendWithFallback", () => {
  it("falls back on 404, 429 and 5xx only", () => {
    expect([404, 429, 500, 502, 503].every((status) => fallsBackOn(status))).toBe(true);
    expect([400, 401, 403, 413, 422].some((status) => fallsBackOn(status))).toBe(false);
  });

  it("falls back on a 400 that refuses the model id, and on no other 400", () => {
    for (const body of ["vendor/gone is not a valid model ID", "No endpoints found for vendor/x.", "Model vendor/x not found", "The model is no longer available"]) {
      expect(fallsBackOn(400, body), body).toBe(true);
    }
    expect(fallsBackOn(400, "messages: field required")).toBe(false);
    expect(fallsBackOn(422, "vendor/x is not a valid model ID")).toBe(false);
  });

  it("reads a 400's body from a copy, so the answer it returns can still be read", async () => {
    const send = vi.fn(async (model: string) => model === "primary"
      ? new Response(JSON.stringify({ error: { message: "primary is not a valid model ID" } }), { status: 400 })
      : new Response("ok"));
    const { response, model } = await sendWithFallback("primary", ["first"], send, () => {});
    expect(send).toHaveBeenCalledTimes(2);
    expect(model).toBe("first");
    expect(await response.text()).toBe("ok");
  });

  it("returns any other 400 as it came, still readable, without trying fallbacks", async () => {
    const send = vi.fn(async () => new Response("messages: field required", { status: 400 }));
    const { response } = await sendWithFallback("primary", ["first"], send, () => {});
    expect(send).toHaveBeenCalledTimes(1);
    expect(await response.text()).toBe("messages: field required");
  });

  it("reads a comma-separated list, trimmed and without repeats", () => {
    expect(modelList(" a/one, b/two ,,a/one ")).toEqual(["a/one", "b/two"]);
    expect(modelList(undefined)).toEqual([]);
  });

  it("tries each fallback in order until one answers, and logs which did", async () => {
    const statuses: Record<string, number> = { primary: 429, first: 503, second: 200 };
    const sent: string[] = [];
    const log = vi.fn();
    const { response, model } = await sendWithFallback("primary", ["first", "second", "third"], async (name) => {
      sent.push(name);
      return answer(statuses[name]!);
    }, log);
    expect(sent).toEqual(["primary", "first", "second"]);
    expect(model).toBe("second");
    expect(response.status).toBe(200);
    expect(log).toHaveBeenLastCalledWith("fallback model second answered");
  });

  it("returns the last error once every model failed", async () => {
    const sent: string[] = [];
    const { response, model } = await sendWithFallback("primary", ["first", "primary"], async (name) => {
      sent.push(name);
      return answer(name === "primary" ? 404 : 500);
    }, () => {});
    expect(sent).toEqual(["primary", "first"]);
    expect(model).toBe("first");
    expect(response.status).toBe(500);
  });

  it("surfaces an error that is not 404, 429 or 5xx without trying fallbacks", async () => {
    const send = vi.fn(async () => answer(401));
    const { response } = await sendWithFallback("primary", ["first"], send, () => {});
    expect(send).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(401);
  });
});

describe("OPENAI_COMPAT_FALLBACK_MODELS on the openai-compat engine", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const reply = (text: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`,
    { headers: { "content-type": "text/event-stream" } });

  it("sends the turn to the next model when the chosen one answers 429 before any output", async () => {
    process.env.OPENAI_COMPAT_URL = "https://llm.example.test/v1";
    process.env.OPENAI_COMPAT_MODEL = "vendor/primary";
    process.env.OPENAI_COMPAT_FALLBACK_MODELS = "vendor/busy, vendor/spare";
    process.env.FAKE_OPENAI_COMPAT_RETRY_SCALE = "0";
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const models: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).endsWith("/models")) return Response.json({ data: [] });
      const { model } = JSON.parse(String(init?.body)) as { model: string };
      models.push(model);
      if (model === "vendor/primary") return new Response("rate limited", { status: 429 });
      if (model === "vendor/busy") return new Response("upstream down", { status: 502 });
      return reply("hello from the spare");
    }));
    const instance = await OpenAICompatDriver.create({
      instanceId: "fallback", displayName: "OpenRouter", enabled: true,
      config: OpenAICompatDriver.defaultConfig(), environment: { OPENAI_COMPAT_API_KEY: "synthetic-fixture-key" },
    });
    const recorder = recordEvents(instance.adapter);
    try {
      await instance.adapter.sendTurn({ threadId: "fallback", text: "hi" });
      expect(await recorder.until((event) => event.type === "turn.completed")).toMatchObject({ ok: true });
      expect(models).toEqual(["vendor/primary", "vendor/busy", "vendor/spare"]);
      expect(console.warn).toHaveBeenCalledWith("openai-compat: fallback model vendor/spare answered");
    } finally {
      recorder.stop();
      await instance.dispose();
    }
  });
});
