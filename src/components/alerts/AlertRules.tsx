import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { ListFilter, Pencil, Plus, Trash2 } from "lucide-react";
import { ALERT_LIMITS, type AlertRule, type AlertRuleAction, type AlertSeverity } from "../../../shared/alerts";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { createAlertRule, deleteAlertRule, listAlertRules, updateAlertRule } from "@/state/alerts";
import { Select } from "../Select";
import { SETTINGS_INPUT, Switch } from "../SettingsPrimitives";
import { LIST_CARD } from "./alert-look";

type Draft = Omit<AlertRule, "id" | "match"> & { id?: string; source: string; minSeverity: AlertSeverity | ""; textContains: string; tag: string };

const EMPTY: Draft = { name: "", enabled: true, action: "inbox", source: "", minSeverity: "", textContains: "", tag: "" };
const ACTIONS: readonly AlertRuleAction[] = ["inbox", "mute", "notify"];

const toDraft = (rule: AlertRule): Draft => ({
  id: rule.id, name: rule.name, enabled: rule.enabled, action: rule.action,
  source: rule.match.source ?? "", minSeverity: rule.match.minSeverity ?? "", textContains: rule.match.textContains ?? "", tag: rule.match.tag ?? "",
});

function fromDraft(draft: Draft): Omit<AlertRule, "id"> {
  const match: AlertRule["match"] = {};
  if (draft.source.trim()) match.source = draft.source.trim();
  if (draft.minSeverity) match.minSeverity = draft.minSeverity;
  if (draft.textContains.trim()) match.textContains = draft.textContains.trim();
  if (draft.tag.trim()) match.tag = draft.tag.trim();
  return { name: draft.name.trim(), enabled: draft.enabled, action: draft.action, match };
}

/** "source is grafana · warning or higher · …", or that it matches every alert. */
function matchSummary(match: AlertRule["match"]): string {
  const parts = [
    match.source && t("alerts.rules.summary.source", { source: match.source }),
    match.minSeverity && t("alerts.rules.summary.severity", { severity: t(`alerts.severity.${match.minSeverity}`) }),
    match.textContains && t("alerts.rules.summary.text", { text: match.textContains }),
    match.tag && t("alerts.rules.summary.tag", { tag: match.tag }),
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : t("alerts.rules.matchAll");
}

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-[12px] font-medium leading-4 text-ink-secondary">{label}</label>
      {children(id)}
    </div>
  );
}

function RuleForm({ initial, onSave, onCancel }: { initial: Draft; onSave: (draft: Draft) => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const edit = (patch: Partial<Draft>) => setDraft((now) => ({ ...now, ...patch }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    void onSave(draft).finally(() => setBusy(false));
  };
  const text = (key: "source" | "textContains" | "tag", label: string) => (
    <Field label={label}>{(id) => <input id={id} value={draft[key]} onChange={(e) => edit({ [key]: e.target.value })} maxLength={ALERT_LIMITS.ruleText}
      placeholder={t("alerts.rules.any")} className={SETTINGS_INPUT} />}</Field>
  );
  return (
    <form onSubmit={submit} data-alert-rule-form className="flex flex-col gap-3 rounded-2xl border border-hairline/50 bg-card/40 p-4">
      <Field label={t("alerts.rules.name")}>{(id) => <input id={id} required value={draft.name} onChange={(e) => edit({ name: e.target.value })}
        maxLength={ALERT_LIMITS.ruleName} className={SETTINGS_INPUT} autoFocus />}</Field>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {text("source", t("alerts.rules.source"))}
        <Field label={t("alerts.rules.minSeverity")}>{(id) => (
          <Select id={id} size="sm" value={draft.minSeverity} onChange={(e) => edit({ minSeverity: e.target.value as Draft["minSeverity"] })}>
            <option value="">{t("alerts.rules.any")}</option>
            {(["info", "warning", "critical"] as const).map((one) => <option key={one} value={one}>{t(`alerts.severity.${one}`)}</option>)}
          </Select>
        )}</Field>
        {text("textContains", t("alerts.rules.textContains"))}
        {text("tag", t("alerts.rules.tag"))}
      </div>
      <Field label={t("alerts.rules.action")}>{(id) => (
        <Select id={id} size="sm" value={draft.action} onChange={(e) => edit({ action: e.target.value as AlertRuleAction })}>
          {ACTIONS.map((one) => <option key={one} value={one}>{t(`alerts.rules.action.${one}`)}</option>)}
        </Select>
      )}</Field>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button type="button" onClick={onCancel} className="ui-button ui-button-md">{t("alerts.rules.cancel")}</button>
        <button type="submit" disabled={busy || !draft.name.trim()} className="ui-button ui-button-md ui-button-primary">{t("alerts.rules.save")}</button>
      </div>
    </form>
  );
}

/** The rules tab: rules in the order they are tried, each with its switch, and a form to add or edit one. */
export function AlertRules() {
  const [rules, setRules] = useState<AlertRule[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => listAlertRules().then((found) => { setRules(found); setFailed(null); }, () => setFailed(t("alerts.loadFailed"))), []);
  useEffect(() => { void load(); }, [load]);
  const act = (work: Promise<unknown>) => work.then(load, (error: unknown) => {
    setFailed(error instanceof Error && error.message ? error.message : t("alerts.actionFailed"));
    throw error;
  });
  const save = (draft: Draft) => act(draft.id ? updateAlertRule({ id: draft.id, ...fromDraft(draft) }) : createAlertRule(fromDraft(draft)))
    .then(() => setEditing(null), () => undefined);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-secondary">{t("alerts.rules.hint")}</p>
        {!editing && <button type="button" data-alert-rule-new onClick={() => setEditing(EMPTY)} className="ui-button ui-button-md gap-1.5"><Plus size={16} aria-hidden="true" />{t("alerts.rules.add")}</button>}
      </div>
      {failed && <p role="alert" className="text-[13px] text-danger">{failed}</p>}
      {editing && !editing.id && <RuleForm initial={editing} onSave={save} onCancel={() => setEditing(null)} />}
      {rules === null ? null : rules.length === 0 && !editing ? (
        <section className="px-6 py-12 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent/10 text-accent"><ListFilter size={22} /></div>
          <p className="text-[14px] text-ink-secondary">{t("alerts.rules.empty")}</p>
        </section>
      ) : rules.length > 0 && (
        <ul aria-label={t("alerts.tab.rules")} className={LIST_CARD}>
          {rules.map((rule) => editing?.id === rule.id ? (
            <li key={rule.id} className="p-2"><RuleForm initial={editing} onSave={save} onCancel={() => setEditing(null)} /></li>
          ) : (
            <li key={rule.id} data-alert-rule={rule.id} className="flex min-w-0 items-center gap-3 px-3 py-3">
              <div className="min-w-0 flex-1">
                <span className={cn("block truncate text-[14px] font-medium leading-5", rule.enabled ? "text-ink" : "text-ink-tertiary")}>{rule.name}</span>
                <span className="mt-0.5 block break-words text-[12px] leading-4 text-ink-tertiary">
                  {matchSummary(rule.match)} → {t(`alerts.rules.action.${rule.action}`)}
                </span>
              </div>
              <Switch checked={rule.enabled} aria-label={t("alerts.rules.toggle", { name: rule.name })}
                onClick={() => void act(updateAlertRule({ ...rule, enabled: !rule.enabled })).catch(() => undefined)} />
              <button type="button" onClick={() => setEditing(toDraft(rule))} aria-label={t("alerts.rules.edit", { name: rule.name })} title={t("alerts.rules.edit", { name: rule.name })} className="ui-icon-button"><Pencil size={16} /></button>
              <button type="button" onClick={() => void act(deleteAlertRule(rule.id)).catch(() => undefined)} aria-label={t("alerts.rules.delete", { name: rule.name })} title={t("alerts.rules.delete", { name: rule.name })} className="ui-icon-button"><Trash2 size={16} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
