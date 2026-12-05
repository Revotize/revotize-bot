// The Alerts inbox as the sidebar's row and the Alerts page show it: the unread count, kept current by the server's
// alerts.changed frames, and the page's list and rules, read when the page asks.
import { useEffect, useSyncExternalStore } from "react";
import type { Alert, AlertInput, AlertListResponse, AlertRule, AlertsChangedFrame } from "../../shared/alerts";
import { listenLiveFrames } from "../lib/live-events";
import { api, ApiError } from "./api";

export type AlertFilter = "all" | "unread" | "critical";

interface AlertsState {
  /** null until the server answers; false when this session may not read alerts (a member, an older server). */
  available: boolean | null;
  unread: number;
  /** Bumped on every change the server announces, so an open page reads its list again. */
  version: number;
}

let state: AlertsState = { available: null, unread: 0, version: 0 };
const listeners = new Set<() => void>();
function set(next: Partial<AlertsState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const get = () => state;
export const useAlertsState = (): AlertsState => useSyncExternalStore(subscribe, get, get);

export async function listAlerts(filter: AlertFilter = "all"): Promise<AlertListResponse> {
  const query = filter === "unread" ? "?unread=1" : filter === "critical" ? "?severity=critical" : "";
  const found = await api<AlertListResponse>(`/api/alerts${query}`);
  set({ available: true, unread: found.unread });
  return found;
}

async function refreshUnread(): Promise<void> {
  try {
    const found = await api<AlertListResponse>("/api/alerts?unread=1&limit=1", { background: true });
    set({ available: true, unread: found.unread });
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status)) set({ available: false });
  }
}

function showAlertNotification(notice: NonNullable<AlertsChangedFrame["notify"]>) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const shown = new Notification(notice.title, { body: notice.body || notice.source, tag: `openmausbot:alert:${notice.id}` });
  shown.onclick = () => window.focus();
}

let listening = 0;
let stopListening: (() => void) | null = null;
/** Keeps the unread count current while any caller is mounted. */
export function useAlertsFeed(): void {
  useEffect(() => {
    listening += 1;
    if (listening === 1) {
      void refreshUnread();
      stopListening = listenLiveFrames({
        onFrame: (frame) => {
          if (frame.kind !== "alerts.changed") return;
          set({ available: true, unread: frame.unread, version: state.version + 1 });
          if (frame.notify) showAlertNotification(frame.notify);
        },
        onMissedFrames: () => { void refreshUnread().then(() => set({ version: state.version + 1 })); },
      });
    }
    return () => {
      listening -= 1;
      if (listening === 0) { stopListening?.(); stopListening = null; }
    };
  }, []);
}

const send = <T,>(path: string, method: string, body?: unknown) => api<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export async function markAlertRead(id: string): Promise<void> {
  await send(`/api/alerts/${id}/read`, "POST");
}
export async function markAllAlertsRead(): Promise<void> {
  const done = await send<{ unread: number }>("/api/alerts/read-all", "POST");
  set({ unread: done.unread });
}
export const deleteAlert = (id: string) => send(`/api/alerts/${id}`, "DELETE");
export const sendAlert = (input: AlertInput) => send<{ alert?: Alert; muted?: true }>("/api/alerts", "POST", input);

export const listAlertRules = async (): Promise<AlertRule[]> => (await api<{ rules: AlertRule[] }>("/api/alert-rules")).rules;
export const createAlertRule = (rule: Omit<AlertRule, "id">) => send<{ rule: AlertRule }>("/api/alert-rules", "POST", rule);
export const updateAlertRule = (rule: AlertRule) => send<{ rule: AlertRule }>(`/api/alert-rules/${rule.id}`, "PUT", rule);
export const deleteAlertRule = (id: string) => send(`/api/alert-rules/${id}`, "DELETE");
