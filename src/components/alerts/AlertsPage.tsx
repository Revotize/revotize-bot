import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, ChevronDown, Trash2 } from "lucide-react";
import type { Alert } from "../../../shared/alerts";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { relativeTime } from "@/lib/memory";
import { deleteAlert, listAlerts, markAlertRead, markAllAlertsRead, sendAlert, useAlertsFeed, useAlertsState, type AlertFilter } from "@/state/alerts";
import { useStoreDispatch } from "@/state/store-select";
import { Segmented } from "../bot-panel/rows";
import { TOOL_PAGE_TITLE, ToolPage, ToolPageActions, ToolPageHeader } from "../ToolPageShell";
import { LIST_CARD, SEVERITY_DOT } from "./alert-look";
import { AlertRules } from "./AlertRules";

const FILTERS: readonly AlertFilter[] = ["all", "unread", "critical"];

function AlertRow({ alert, expanded, onToggle, onDelete }: { alert: Alert; expanded: boolean; onToggle: () => void; onDelete: () => void }) {
  const bodyId = `alert-body-${alert.id}`;
  return (
    <li data-alert={alert.id} data-alert-unread={alert.read ? undefined : ""}>
      <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={bodyId}
        className="flex w-full min-w-0 items-start gap-3 rounded-2xl px-3 py-3 text-start transition-colors hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-focus">
        <span aria-hidden="true" className={cn("mt-1.5 size-2 shrink-0 rounded-full", SEVERITY_DOT[alert.severity])} />
        <span className="sr-only">{t(`alerts.severity.${alert.severity}`)}</span>
        <span className="min-w-0 flex-1">
          <span className={cn("block break-words text-[14px] leading-5", alert.read ? "font-normal text-ink-secondary" : "font-semibold text-ink")}>{alert.title}</span>
          <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-ink-tertiary">
            <span className="min-w-0 truncate">{alert.source}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={new Date(alert.createdAt).toISOString()} className="shrink-0">{relativeTime(alert.createdAt)}</time>
          </span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={cn("mt-0.5 shrink-0 text-ink-tertiary transition-transform motion-reduce:transition-none", expanded && "rotate-180")} />
      </button>
      {expanded && (
        <div id={bodyId} className="px-3 pb-3 ps-8">
          {alert.body
            ? <p className="whitespace-pre-wrap break-words text-[13px] leading-[18px] text-ink-secondary">{alert.body}</p>
            : <p className="text-[13px] leading-[18px] text-ink-tertiary">{t("alerts.noBody")}</p>}
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {alert.tags.map((tag) => <span key={tag} className="ui-chip bg-ink/[0.06] text-ink-secondary">{tag}</span>)}
            <button type="button" onClick={onDelete} aria-label={t("alerts.delete")} title={t("alerts.delete")} className="ui-icon-button ms-auto"><Trash2 size={16} /></button>
          </div>
        </div>
      )}
    </li>
  );
}

function AlertList() {
  const { unread, version } = useAlertsState();
  const [filter, setFilter] = useState<AlertFilter>("all");
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const loads = useRef(0);
  const load = useCallback(async () => {
    const turn = ++loads.current;
    try {
      const found = await listAlerts(filter);
      if (turn === loads.current) { setAlerts(found.alerts); setFailed(null); }
    } catch {
      if (turn === loads.current) setFailed(t("alerts.loadFailed"));
    }
  }, [filter]);
  useEffect(() => { void load(); }, [load, version]);

  const act = (work: Promise<unknown>) => void work.then(load, () => setFailed(t("alerts.actionFailed")));
  const toggle = (alert: Alert) => {
    setExpanded(expanded === alert.id ? null : alert.id);
    if (!alert.read) {
      setAlerts((now) => now?.map((one) => one.id === alert.id ? { ...one, read: true } : one) ?? now);
      act(markAlertRead(alert.id));
    }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("alerts.filter.label")} className="flex flex-wrap items-center gap-1.5">
          {FILTERS.map((one) => (
            <button key={one} type="button" data-alert-filter={one} aria-pressed={filter === one} onClick={() => setFilter(one)}
              className={cn("ui-pill", filter === one && "bg-raised text-ink")}>{t(`alerts.filter.${one}`)}</button>
          ))}
        </div>
        <button type="button" disabled={unread === 0} onClick={() => act(markAllAlertsRead())} className="ui-button ui-button-sm ui-button-ghost ms-auto">
          {t("alerts.markAllRead")}
        </button>
      </div>
      {failed && <p role="alert" className="mb-3 text-[13px] text-danger">{failed}</p>}
      {alerts === null ? null : alerts.length === 0 ? (
        <section className="px-6 py-16 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-accent/10 text-accent"><BellRing size={22} /></div>
          <p className="text-[14px] text-ink-secondary">{t(filter === "all" ? "alerts.empty" : "alerts.emptyFiltered")}</p>
          {filter === "all" && <p className="mt-1 text-[13px] text-ink-tertiary">{t("alerts.emptyHint")}</p>}
        </section>
      ) : (
        <ul aria-label={t("alerts.title")} className={LIST_CARD}>
          {alerts.map((alert) => <AlertRow key={alert.id} alert={alert} expanded={expanded === alert.id} onToggle={() => toggle(alert)}
            onDelete={() => act(deleteAlert(alert.id))} />)}
        </ul>
      )}
    </>
  );
}

/** The Alerts inbox: alerts newest first with their filters, and the rules that sort incoming ones. */
export function AlertsPage() {
  useAlertsFeed();
  const dispatch = useStoreDispatch();
  const back = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<"alerts" | "rules">("alerts");
  const [sent, setSent] = useState<"sending" | "muted" | "failed" | null>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  const sendTest = () => {
    setSent("sending");
    void sendAlert({ source: t("alerts.test.source"), severity: "info", title: t("alerts.test.title"), body: t("alerts.test.body"), tags: ["test"] })
      .then((done) => setSent(done.muted ? "muted" : null), () => setSent("failed"));
  };
  return (
    <ToolPage label={t("alerts.title")}>
      <ToolPageHeader backLabel={t("automations.back")} onBack={() => dispatch({ type: "showChat" })} backRef={back}>
        <h1 className={TOOL_PAGE_TITLE}>{t("alerts.title")}</h1>
        <ToolPageActions>
          <button type="button" data-alert-send-test onClick={sendTest} disabled={sent === "sending"} className="ui-button ui-button-md">{t("alerts.sendTest")}</button>
        </ToolPageActions>
      </ToolPageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto" data-alerts-page={tab}>
        <div className="mx-auto w-full max-w-2xl p-4 sm:p-6">
          {(sent === "muted" || sent === "failed") && (
            <p role="status" className={cn("mb-3 text-[13px]", sent === "failed" ? "text-danger" : "text-ink-secondary")}>{t(sent === "failed" ? "alerts.actionFailed" : "alerts.test.muted")}</p>
          )}
          <div className="mb-4">
            <Segmented label={t("alerts.tabs")} attr="data-alerts-tab" value={tab} onChange={setTab}
              options={[{ value: "alerts", label: t("alerts.tab.alerts") }, { value: "rules", label: t("alerts.tab.rules") }]} />
          </div>
          {tab === "alerts" ? <AlertList /> : <AlertRules />}
        </div>
      </div>
    </ToolPage>
  );
}
