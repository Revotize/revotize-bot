// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { MCP_PRESETS } from "../../shared/mcp-presets";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: vi.fn(async () => {}) }));

import { McpPresetPicker } from "./McpPresetPicker";

const SECRET = "BSA-secret-9d8e7f6a5b4c";
let host: HTMLDivElement;
let root: Root;
const settle = () => act(async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); });

beforeEach(() => {
  setLocale("en");
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => {
    if (path === "/api/mcp/presets") return { presets: MCP_PRESETS };
    return { servers: [{ name: "brave-search", enabled: false, command: "npx", args: [], envKeys: ["BRAVE_API_KEY"] }] };
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("McpPresetPicker", () => {
  it("installs a preset with the pasted key and hands back the saved list", async () => {
    const onInstalled = vi.fn();
    await act(async () => root.render(createElement(McpPresetPicker, { disabled: false, taken: ["github"], onInstalled })));
    await settle();
    expect(host.querySelector<HTMLButtonElement>("[data-mcp-preset=github]")!.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLButtonElement>("[data-mcp-preset=brave-search]")!.click());
    const submit = host.querySelector<HTMLButtonElement>("button[type=submit]")!;
    expect(submit.disabled).toBe(true);
    const field = host.querySelector<HTMLInputElement>("input[name=BRAVE_API_KEY]")!;
    expect(field.type).toBe("password");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, SECRET);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => submit.click());
    await settle();
    expect(fixture.api).toHaveBeenCalledWith("/api/mcp/presets/brave-search/install", { method: "POST", body: JSON.stringify({ secrets: { BRAVE_API_KEY: SECRET } }) });
    expect(onInstalled).toHaveBeenCalledWith([expect.objectContaining({ name: "brave-search" })], "brave-search");
    expect(host.querySelector("input[name=BRAVE_API_KEY]")).toBeNull();
  });
});
