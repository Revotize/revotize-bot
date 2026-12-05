export const LAST_CONVERSATION_KEY = "openmausbot.lastConversation.v1";

export type LastConversation = { id: string; threadId?: string };

function parseLastConversation(raw: unknown): LastConversation | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const text = raw.trim();
  if (!text.startsWith("{")) return { id: text };
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object") return null;
    const { id, threadId } = parsed as Record<string, unknown>;
    if (typeof id !== "string" || !id.trim()) return null;
    return typeof threadId === "string" && threadId ? { id, threadId } : { id };
  } catch {
    return null;
  }
}

export function readLastConversation(): LastConversation | null {
  try {
    return parseLastConversation(globalThis.localStorage?.getItem(LAST_CONVERSATION_KEY));
  } catch {
    return null;
  }
}

/** What was open when this page loaded, before this page remembers anything itself. */
export const conversationAtLaunch: LastConversation | null = readLastConversation();

export function rememberConversation(id: string, threadId?: string): void {
  try {
    globalThis.localStorage?.setItem(LAST_CONVERSATION_KEY, JSON.stringify(threadId ? { id, threadId } : { id }));
  } catch {
  }
}

export function openConversationThread(state: { selectedId: string; bots: readonly { id: string; threadId: string }[]; groups: readonly { id: string; threadId: string }[] }): string | undefined {
  return (state.bots.find((bot) => bot.id === state.selectedId) ?? state.groups.find((group) => group.id === state.selectedId))?.threadId;
}
