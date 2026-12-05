export type { AlertsChangedFrame } from "../packages/phone-protocol/src/alerts-frame.ts";

export const ALERT_SEVERITIES = ["info", "warning", "critical"] as const;
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number];

export const ALERT_RULE_ACTIONS = ["inbox", "mute", "notify"] as const;
export type AlertRuleAction = (typeof ALERT_RULE_ACTIONS)[number];

export const ALERT_LIMITS = { source: 100, title: 200, body: 8000, tags: 100, tag: 64, ruleName: 100, ruleText: 200 } as const;

/** One alert in the inbox, as GET /api/alerts returns it. */
export interface Alert {
  id: string;
  createdAt: number;
  source: string;
  severity: AlertSeverity;
  title: string;
  body: string;
  tags: string[];
  read: boolean;
  /** The rule that matched it on arrival, when one did. */
  ruleId?: string;
}

/** Every condition given must hold; a rule with no conditions matches every alert. */
export interface AlertRuleMatch {
  /** Equal to the alert's source, ignoring case. */
  source?: string;
  /** The alert's severity is this or higher (info < warning < critical). */
  minSeverity?: AlertSeverity;
  /** Found in the alert's title or body, ignoring case. */
  textContains?: string;
  /** One of the alert's tags, ignoring case. */
  tag?: string;
}

/** Rules are tried in list order; the first enabled rule that matches decides what happens to an incoming alert. */
export interface AlertRule {
  id: string;
  name: string;
  enabled: boolean;
  match: AlertRuleMatch;
  action: AlertRuleAction;
}

export interface AlertListResponse {
  alerts: Alert[];
  unread: number;
}

/** What POST /api/alerts and POST /api/alerts/ingest take. */
export interface AlertInput {
  source: string;
  severity: AlertSeverity;
  title: string;
  body?: string;
  tags?: string[];
}
