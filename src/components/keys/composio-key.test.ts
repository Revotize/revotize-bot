import { describe, expect, it } from "vitest";
import type { ConfigStatus } from "@/state/store";
import { keyHint, withoutKeyHints } from "../../../server/key-hint.ts";
import { keyEntry, keyHidden, savedState } from "./key-catalog";

const KEY = "ak_live_0123456789abcdefWXYZ";
const selfHosted = (composio: ConfigStatus["composio"]) => ({ features: { cloudMenu: false }, composio } as unknown as ConfigStatus);

describe("the Composio key on a self-hosted server", () => {
  it("is shown with the cloud menu hidden, and saves and clears through composio.apiKey", () => {
    const entry = keyEntry("composio");
    expect(keyHidden("composio", selfHosted({ configured: false, mode: "self-hosted" } as ConfigStatus["composio"]))).toBe(false);
    expect(entry.target?.patch(KEY, true)).toEqual({ composio: { apiKey: KEY } });
    expect(entry.target?.patch("", false)).toEqual({ composio: { apiKey: "" } });
  });

  it("reads back as set or not set with at most the last four characters", () => {
    const entry = keyEntry("composio");
    const status = { ...keyHint(KEY), configured: true, mode: "self-hosted" };
    expect(JSON.stringify(status)).not.toContain(KEY.slice(0, -4));
    expect(savedState(entry, selfHosted(status as ConfigStatus["composio"]))).toEqual({ configured: true, last4: "WXYZ" });
    expect(savedState(entry, selfHosted({ configured: false, mode: "self-hosted" } as ConfigStatus["composio"]))).toEqual({ configured: false });
    expect(withoutKeyHints({ composio: status })).toEqual({ composio: { configured: true, mode: "self-hosted" } });
  });
});
