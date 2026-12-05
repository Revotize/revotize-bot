// The Alerts row under the Inbox row: its unread count as a badge, its name bold while any alert is unread. A session
// that may not read alerts (a Team Cloud member, an older server) has no row.
import { BellRing } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAlertsFeed, useAlertsState } from "@/state/alerts";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function SidebarAlertsRow({ icons, large, onOpened }: { icons: boolean; large: boolean; onOpened?: () => void }) {
  useAlertsFeed();
  const { available, unread } = useAlertsState();
  const open = useStoreSelector((state) => state.activeView === "alerts");
  const dispatch = useStoreDispatch();
  if (!available) return null;
  const shown = unread > 9 ? "9+" : String(unread);
  const label = unread > 0 ? t("alerts.row.count", { count: unread }) : t("alerts.title");
  const toggle = () => {
    if (open) dispatch({ type: "showChat" });
    else { dispatch({ type: "showAlerts" }); onOpened?.(); }
  };
  if (icons) {
    return (
      <button type="button" data-sidebar-alerts={unread} aria-label={label} title={label} aria-pressed={open} onClick={toggle}
        className={cn("relative mx-auto mb-1 flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", open && "bg-raised text-ink")}>
        <BellRing size={20} aria-hidden="true" />
        {unread > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-warning px-0.5 text-[10px] font-semibold leading-4 text-panel">{shown}</span>}
      </button>
    );
  }
  return (
    <div className="px-3 pb-1">
      <button type="button" data-sidebar-alerts={unread} aria-label={label} title={label} aria-pressed={open} onClick={toggle}
        className="flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-raised/60 focus-visible:ring-2 focus-visible:ring-accent/60">
        <span className={cn("relative grid shrink-0 place-items-center rounded-full", open ? "bg-ink/[0.16] text-ink" : "bg-raised text-ink-secondary", large ? "size-9" : "size-8")}>
          <BellRing size={16} aria-hidden="true" />
        </span>
        <span className={cn("min-w-0 flex-1 truncate text-[14px] leading-5 text-ink", unread > 0 ? "font-semibold" : "font-medium")}>{t("alerts.title")}</span>
        {unread > 0 && <span aria-hidden="true" className="shrink-0 rounded-full bg-warning px-1.5 text-[11px] font-semibold tabular-nums text-panel">{shown}</span>}
      </button>
    </div>
  );
}
