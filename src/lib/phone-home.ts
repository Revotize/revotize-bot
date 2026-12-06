import { useSyncExternalStore } from "react";

/** A UX note for this tab only: Home already showed, so a reload stays on the conversation. Never auth. */
const SHOWN_KEY = "revotize.phoneHome.shown";
/** A UX note for this device: the Setting up moment already played once. Never auth. */
const SETUP_SEEN_KEY = "revotize.phoneHome.setupSeen";

let open = false;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

function storage(kind: "localStorage" | "sessionStorage"): Storage | null {
  try { return globalThis.window?.[kind] ?? null; } catch { return null; }
}

export function homeShownThisSession(): boolean {
  return storage("sessionStorage")?.getItem(SHOWN_KEY) === "1";
}

export function setupSeenOnDevice(): boolean {
  return storage("localStorage")?.getItem(SETUP_SEEN_KEY) === "1";
}

export function markSetupSeen(): void {
  try { storage("localStorage")?.setItem(SETUP_SEEN_KEY, "1"); } catch {}
}

export function openPhoneHome(): void {
  try { storage("sessionStorage")?.setItem(SHOWN_KEY, "1"); } catch {}
  if (open) return;
  open = true;
  emit();
}

export function closePhoneHome(): void {
  if (!open) return;
  open = false;
  emit();
}

export function usePhoneHomeOpen(): boolean {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => open, () => false);
}
