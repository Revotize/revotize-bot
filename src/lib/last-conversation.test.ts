import { afterEach, describe, expect, it, vi } from "vitest";

import { LAST_CONVERSATION_KEY, openConversationThread, readLastConversation, rememberConversation } from "./last-conversation";

const surface = (initial: Record<string, string> = {}) => {
  const stored = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    stored,
  };
};

describe("last conversation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("readLastConversation returns null with nothing stored", () => {
    vi.stubGlobal("localStorage", surface());
    expect(readLastConversation()).toBeNull();
  });

  it("readLastConversation ignores a corrupt value", () => {
    vi.stubGlobal("localStorage", surface({ [LAST_CONVERSATION_KEY]: "   " }));
    expect(readLastConversation()).toBeNull();
    vi.stubGlobal("localStorage", { getItem: () => 42, setItem: () => {} });
    expect(readLastConversation()).toBeNull();
  });

  it("rememberConversation round-trips through storage", () => {
    const store = surface();
    vi.stubGlobal("localStorage", store);
    rememberConversation("room-7");
    expect(readLastConversation()).toEqual({ id: "room-7" });
    rememberConversation("bot-1", "side");
    expect(JSON.parse(store.stored.get(LAST_CONVERSATION_KEY)!)).toEqual({ id: "bot-1", threadId: "side" });
    expect(readLastConversation()).toEqual({ id: "bot-1", threadId: "side" });
  });

  it("reads a bare id stored by an older build", () => {
    vi.stubGlobal("localStorage", surface({ [LAST_CONVERSATION_KEY]: "bot-1" }));
    expect(readLastConversation()).toEqual({ id: "bot-1" });
  });

  it("ignores stored JSON without an id", () => {
    for (const raw of ['{"threadId":"t"}', "{broken", '{"id":""}']) {
      vi.stubGlobal("localStorage", surface({ [LAST_CONVERSATION_KEY]: raw }));
      expect(readLastConversation()).toBeNull();
    }
  });

  it("openConversationThread names the open bot's or room's thread", () => {
    const state = { bots: [{ id: "b", threadId: "bt" }], groups: [{ id: "g", threadId: "gt" }] };
    expect(openConversationThread({ ...state, selectedId: "b" })).toBe("bt");
    expect(openConversationThread({ ...state, selectedId: "g" })).toBe("gt");
    expect(openConversationThread({ ...state, selectedId: "" })).toBeUndefined();
  });

  it("a throwing storage surface never breaks reads or writes", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readLastConversation()).toBeNull();
    expect(() => rememberConversation("bot-1")).not.toThrow();
  });
});
