/** Sent whenever the Alerts inbox changes; `notify` carries an alert that a "notify" rule matched on arrival. */
export interface AlertsChangedFrame {
  kind: "alerts.changed";
  unread: number;
  notify?: { id: string; title: string; body: string; severity: "info" | "warning" | "critical"; source: string };
}
