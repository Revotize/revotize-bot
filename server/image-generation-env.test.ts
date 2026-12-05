import { describe, expect, it, vi } from "vitest";

import { imageGenWithEnv, imageSlotFromEnv } from "./image-generation-config.ts";
import { generateImage, imageChosenInSettings, imageSlots } from "./image-generation.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const OPENROUTER = { OMB_IMAGE_PROVIDER: "openrouter" };

describe("OMB_IMAGE_PROVIDER", () => {
  it("makes OpenRouter the base with its default model when config.json saves no provider", () => {
    const imageGen = imageGenWithEnv(undefined, OPENROUTER);
    expect(imageGen.primary).toEqual({ provider: "openrouter", model: "google/gemini-2.5-flash-image" });
    expect(imageChosenInSettings({ imageGen })).toBe(true);
    expect(imageSlots({ openrouter: { key: "or-secret" }, imageGen }).primary).toEqual({ provider: "openrouter", model: "google/gemini-2.5-flash-image" });
  });

  it("uses OMB_IMAGE_MODEL, and the default for a model that is not a plain ID or looks like a key", () => {
    expect(imageSlotFromEnv({ ...OPENROUTER, OMB_IMAGE_MODEL: " openai/gpt-5-image " })).toEqual({ provider: "openrouter", model: "openai/gpt-5-image" });
    for (const model of ["", "bad\nmodel", "sk-or-v1-0123456789abcdef0123456789abcdef0123456789abcdef"]) {
      expect(imageSlotFromEnv({ ...OPENROUTER, OMB_IMAGE_MODEL: model }), model).toEqual({ provider: "openrouter", model: "google/gemini-2.5-flash-image" });
    }
  });

  it("lets a provider saved in config.json win, and ignores other or missing values", () => {
    const env = { ...OPENROUTER, OMB_IMAGE_MODEL: "openai/gpt-5-image" };
    expect(imageGenWithEnv({ primary: { provider: "xai" } }, env).primary).toEqual({ provider: "xai" });
    expect(imageGenWithEnv({ provider: "openai" }, env)).toEqual({ provider: "openai" });
    expect(imageGenWithEnv({ maxPerTurn: 2 }, env)).toEqual({ maxPerTurn: 2, primary: { provider: "openrouter", model: "openai/gpt-5-image" } });
    expect(imageGenWithEnv(undefined, { OMB_IMAGE_PROVIDER: "openai" }).primary).toBeUndefined();
    expect(imageGenWithEnv(undefined, {}).primary).toBeUndefined();
  });

  it("sends OpenRouter's image request with the OpenRouter connection's key", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ data: [{ b64_json: PNG.toString("base64") }] })));
    const cfg = { openrouter: { key: "or-secret" }, imageGen: imageGenWithEnv(undefined, { ...OPENROUTER, OMB_IMAGE_MODEL: "openai/gpt-5-image" }) };
    const made = await generateImage(cfg, { prompt: "a red kite over dunes", aspect: "9:16" }, { fetchImpl: fetchMock });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://openrouter.ai/api/v1/images");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer or-secret");
    expect(JSON.parse(String(init?.body))).toEqual({ model: "openai/gpt-5-image", prompt: "a red kite over dunes", aspect_ratio: "9:16" });
    expect(made).toMatchObject({ provider: "openrouter", model: "openai/gpt-5-image", usedFallback: false });
  });
});
