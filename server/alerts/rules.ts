import { ALERT_LIMITS, ALERT_RULE_ACTIONS, ALERT_SEVERITIES, type AlertInput, type AlertRule, type AlertRuleAction, type AlertRuleMatch, type AlertSeverity } from "../../shared/alerts.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const SEVERITY_RANK: Record<AlertSeverity, number> = { info: 0, warning: 1, critical: 2 };

export const isSeverity = (value: unknown): value is AlertSeverity => typeof value === "string" && (ALERT_SEVERITIES as readonly string[]).includes(value);
const isAction = (value: unknown): value is AlertRuleAction => typeof value === "string" && (ALERT_RULE_ACTIONS as readonly string[]).includes(value);
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function clip(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

/** Over-long text is cut to its cap rather than refused, so an alert is never lost to its size; wrong types are refused. */
export function parseAlertInput(body: unknown): Parsed<Required<AlertInput>> {
  if (!isRecord(body)) return { ok: false, error: "Send a JSON object." };
  const source = typeof body.source === "string" ? body.source.trim() : "";
  if (!source) return { ok: false, error: "source is required." };
  if (!isSeverity(body.severity)) return { ok: false, error: `severity must be one of ${ALERT_SEVERITIES.join(", ")}.` };
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) return { ok: false, error: "title is required." };
  if (body.body !== undefined && body.body !== null && typeof body.body !== "string") return { ok: false, error: "body must be a string." };
  if (body.tags !== undefined && body.tags !== null && (!Array.isArray(body.tags) || body.tags.some((tag) => typeof tag !== "string"))) {
    return { ok: false, error: "tags must be an array of strings." };
  }
  const tags: string[] = [];
  for (const raw of (body.tags ?? []) as string[]) {
    const tag = clip(raw.trim(), ALERT_LIMITS.tag);
    if (tag && !tags.some((known) => known.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    if (tags.length === ALERT_LIMITS.tags) break;
  }
  return {
    ok: true,
    value: {
      source: clip(source, ALERT_LIMITS.source),
      severity: body.severity,
      title: clip(title, ALERT_LIMITS.title),
      body: clip(typeof body.body === "string" ? body.body : "", ALERT_LIMITS.body),
      tags,
    },
  };
}

export function parseRuleInput(body: unknown): Parsed<Omit<AlertRule, "id">> {
  if (!isRecord(body)) return { ok: false, error: "Send a JSON object." };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { ok: false, error: "name is required." };
  if (Array.from(name).length > ALERT_LIMITS.ruleName) return { ok: false, error: `name is longer than ${ALERT_LIMITS.ruleName} characters.` };
  if (body.enabled !== undefined && typeof body.enabled !== "boolean") return { ok: false, error: "enabled must be true or false." };
  if (!isAction(body.action)) return { ok: false, error: `action must be one of ${ALERT_RULE_ACTIONS.join(", ")}.` };
  if (body.match !== undefined && !isRecord(body.match)) return { ok: false, error: "match must be an object." };
  const given = (body.match ?? {}) as Record<string, unknown>;
  const match: AlertRuleMatch = {};
  for (const key of ["source", "textContains", "tag"] as const) {
    const value = given[key];
    if (value === undefined || value === null || value === "") continue;
    if (typeof value !== "string") return { ok: false, error: `match.${key} must be a string.` };
    const trimmed = value.trim();
    if (Array.from(trimmed).length > ALERT_LIMITS.ruleText) return { ok: false, error: `match.${key} is longer than ${ALERT_LIMITS.ruleText} characters.` };
    if (trimmed) match[key] = trimmed;
  }
  if (given.minSeverity !== undefined && given.minSeverity !== null && given.minSeverity !== "") {
    if (!isSeverity(given.minSeverity)) return { ok: false, error: `match.minSeverity must be one of ${ALERT_SEVERITIES.join(", ")}.` };
    match.minSeverity = given.minSeverity;
  }
  return { ok: true, value: { name, enabled: body.enabled ?? true, match, action: body.action } };
}

export function ruleMatches(match: AlertRuleMatch, alert: Required<AlertInput>): boolean {
  const folded = (text: string) => text.toLocaleLowerCase("en");
  if (match.source !== undefined && folded(match.source) !== folded(alert.source)) return false;
  if (match.minSeverity !== undefined && SEVERITY_RANK[alert.severity] < SEVERITY_RANK[match.minSeverity]) return false;
  if (match.textContains !== undefined) {
    const needle = folded(match.textContains);
    if (!folded(alert.title).includes(needle) && !folded(alert.body).includes(needle)) return false;
  }
  if (match.tag !== undefined && !alert.tags.some((tag) => folded(tag) === folded(match.tag!))) return false;
  return true;
}

export type RuleDecision = { action: AlertRuleAction; ruleId?: string };

export function decide(rules: readonly AlertRule[], alert: Required<AlertInput>): RuleDecision {
  const rule = rules.find((one) => one.enabled && ruleMatches(one.match, alert));
  return rule ? { action: rule.action, ruleId: rule.id } : { action: "inbox" };
}
