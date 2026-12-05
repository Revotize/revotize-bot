import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import type { McpPreset } from "../../shared/mcp-presets";
import type { McpServerListing } from "./mcp-draft";

const FIELD = "mt-1.5 w-full rounded-lg border border-hairline/60 bg-raised px-3 py-2.5 font-mono text-[12px] text-ink outline-none focus:border-accent";
const LABEL = "text-[12px] font-medium text-ink-secondary";

export function McpPresetPicker({ disabled, taken, onInstalled }: {
  disabled: boolean;
  taken: readonly string[];
  onInstalled: (servers: McpServerListing[], name: string) => void;
}) {
  const [presets, setPresets] = useState<McpPreset[] | null>(null);
  const [chosen, setChosen] = useState<McpPreset | null>(null);
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [installing, setInstalling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    api<{ presets?: McpPreset[] }>("/api/mcp/presets")
      .then((result) => { if (live) setPresets(result.presets ?? []); })
      .catch(() => { if (live) setPresets([]); });
    return () => { live = false; };
  }, []);

  if (!presets?.length) return null;

  const choose = (preset: McpPreset | null) => {
    setChosen(preset);
    setSecrets({});
    setError(null);
  };
  const missing = chosen?.secrets.some((secret) => !secret.optional && !secrets[secret.name]?.trim()) ?? true;

  async function install() {
    if (!chosen) return;
    setInstalling(true);
    setError(null);
    try {
      const result = await api<{ servers?: McpServerListing[] }>(`/api/mcp/presets/${chosen.id}/install`, {
        method: "POST",
        body: JSON.stringify({ secrets }),
      });
      onInstalled(result.servers ?? [], chosen.id);
      choose(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div data-mcp-presets className="mt-4 rounded-2xl border border-hairline/50 bg-card px-4 py-4 sm:px-5">
      <div className="text-[13px] font-medium text-ink">{t("mcp.presets.title")}</div>
      <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("mcp.presets.desc")}</p>
      <div role="group" aria-label={t("mcp.presets.title")} className="mt-3 flex flex-wrap gap-2">
        {presets.map((preset) => {
          const added = taken.includes(preset.id);
          return (
            <button
              key={preset.id}
              type="button"
              data-mcp-preset={preset.id}
              aria-pressed={chosen?.id === preset.id}
              disabled={disabled || installing || added}
              title={added ? t("mcp.presets.added") : preset.description}
              onClick={() => choose(chosen?.id === preset.id ? null : preset)}
              className={cn("ui-pill", chosen?.id === preset.id && "border-accent text-ink")}
            >
              {preset.name}
            </button>
          );
        })}
      </div>
      {chosen && (
        <form className="mt-4" onSubmit={(event) => { event.preventDefault(); void install(); }}>
          <p className="text-[12px] leading-relaxed text-ink-secondary">{chosen.description}</p>
          {!chosen.verified && <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("mcp.presets.unverified")}</p>}
          {chosen.manualSetup && <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{chosen.manualSetup}</p>}
          {chosen.signIn && <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("mcp.presets.signIn")}</p>}
          {chosen.secrets.map((secret) => (
            <label key={secret.name} className="mt-3 block">
              <span className={LABEL}>{secret.optional ? t("mcp.presets.optional", { label: secret.label }) : secret.label}</span>
              <input
                type="password"
                name={secret.name}
                autoComplete="new-password"
                spellCheck={false}
                value={secrets[secret.name] ?? ""}
                onChange={(event) => setSecrets((current) => ({ ...current, [secret.name]: event.target.value }))}
                className={FIELD}
              />
              {secret.help && <span className="mt-1 block text-[11px] text-ink-secondary">{secret.help}</span>}
            </label>
          ))}
          {error && <div role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</div>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="submit" className="ui-button ui-button-primary" disabled={disabled || installing || missing}>
              {t("mcp.presets.install")}
            </button>
            <button type="button" className="ui-button" disabled={installing} onClick={() => choose(null)}>{t("mcp.presets.cancel")}</button>
            <button type="button" className="ui-button ui-button-ghost ms-auto" onClick={() => void openExternalLink(chosen.docs)}>
              <ExternalLink size={14} /> {t("mcp.presets.docs")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
