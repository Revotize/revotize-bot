import type { AlertSeverity } from "../../../shared/alerts";

export const SEVERITY_DOT: Record<AlertSeverity, string> = { info: "bg-ink-tertiary", warning: "bg-warning", critical: "bg-danger" };
export const LIST_CARD = "flex flex-col divide-y divide-hairline/40 rounded-2xl border border-hairline/50 bg-card/40";
