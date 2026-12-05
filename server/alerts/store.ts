import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync } from "node:fs";

import type { Alert, AlertInput, AlertRule, AlertSeverity } from "../../shared/alerts.ts";
import { writeFileAtomic } from "../atomic.ts";
import { isSeverity, parseRuleInput } from "./rules.ts";

export const ALERTS_FILE = "alerts.json";
export const MAX_STORED_ALERTS = 5000;

interface AlertsFile {
  version: 1;
  alerts: Alert[];
  rules: AlertRule[];
}

export interface AlertFilter {
  unread?: boolean;
  severity?: readonly AlertSeverity[];
  limit?: number;
}

export type AlertStore = ReturnType<typeof openAlertStore>;

function readable(alert: unknown): alert is Alert {
  const row = alert as Partial<Alert> | null;
  return Boolean(row) && typeof row!.id === "string" && typeof row!.createdAt === "number" && typeof row!.title === "string" &&
    typeof row!.source === "string" && isSeverity(row!.severity) && typeof row!.read === "boolean";
}

function load(path: string): AlertsFile {
  if (!existsSync(path)) return { version: 1, alerts: [], rules: [] };
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<AlertsFile>;
    const alerts = (Array.isArray(parsed.alerts) ? parsed.alerts : []).filter(readable)
      .map((alert) => ({ ...alert, body: typeof alert.body === "string" ? alert.body : "", tags: Array.isArray(alert.tags) ? alert.tags.filter((tag) => typeof tag === "string") : [] }));
    const rules = (Array.isArray(parsed.rules) ? parsed.rules : []).flatMap((rule: AlertRule) => {
      const checked = typeof rule?.id === "string" ? parseRuleInput(rule) : null;
      return checked?.ok ? [{ id: rule.id, ...checked.value }] : [];
    });
    return { version: 1, alerts, rules };
  } catch {
    renameSync(path, `${path}.unreadable-${Date.now()}`);
    return { version: 1, alerts: [], rules: [] };
  }
}

/** Alerts newest first and rules in the order they are tried, both in one JSON file written whole on every change. */
export function openAlertStore(path: string, now: () => number = Date.now) {
  const data = load(path);
  const save = () => writeFileAtomic(path, `${JSON.stringify(data)}\n`);
  const alertAt = (id: string) => data.alerts.findIndex((alert) => alert.id === id);
  const ruleAt = (id: string) => data.rules.findIndex((rule) => rule.id === id);

  return {
    path,
    list(filter: AlertFilter = {}): Alert[] {
      const limit = Math.min(Math.max(1, filter.limit ?? 200), 1000);
      const out: Alert[] = [];
      for (const alert of data.alerts) {
        if (filter.unread && alert.read) continue;
        if (filter.severity?.length && !filter.severity.includes(alert.severity)) continue;
        out.push(alert);
        if (out.length === limit) break;
      }
      return out;
    },
    unread: (): number => data.alerts.reduce((count, alert) => count + (alert.read ? 0 : 1), 0),
    add(input: Required<AlertInput>, ruleId?: string): Alert {
      const alert: Alert = { id: randomUUID(), createdAt: now(), ...input, read: false, ...(ruleId ? { ruleId } : {}) };
      data.alerts.unshift(alert);
      if (data.alerts.length > MAX_STORED_ALERTS) data.alerts.length = MAX_STORED_ALERTS;
      save();
      return alert;
    },
    markRead(id: string): Alert | null {
      const at = alertAt(id);
      if (at < 0) return null;
      if (!data.alerts[at]!.read) { data.alerts[at] = { ...data.alerts[at]!, read: true }; save(); }
      return data.alerts[at]!;
    },
    markAllRead(): number {
      let changed = 0;
      data.alerts = data.alerts.map((alert) => { if (alert.read) return alert; changed += 1; return { ...alert, read: true }; });
      if (changed) save();
      return changed;
    },
    remove(id: string): boolean {
      const at = alertAt(id);
      if (at < 0) return false;
      data.alerts.splice(at, 1);
      save();
      return true;
    },
    rules: (): AlertRule[] => data.rules.slice(),
    addRule(rule: Omit<AlertRule, "id">): AlertRule {
      const created = { id: randomUUID(), ...rule };
      data.rules.push(created);
      save();
      return created;
    },
    replaceRule(id: string, rule: Omit<AlertRule, "id">): AlertRule | null {
      const at = ruleAt(id);
      if (at < 0) return null;
      data.rules[at] = { id, ...rule };
      save();
      return data.rules[at]!;
    },
    removeRule(id: string): boolean {
      const at = ruleAt(id);
      if (at < 0) return false;
      data.rules.splice(at, 1);
      save();
      return true;
    },
  };
}
