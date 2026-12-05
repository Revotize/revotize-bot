import { mcpPreset, mcpPresetEntry } from "../shared/mcp-presets.ts";
import { parseMcpServerMutation, type StoredMcpServer } from "./mcp-registry.ts";

export type PresetInstall =
  | { ok: true; name: string; server: StoredMcpServer }
  | { ok: false; status: number; error: string };

/** Security: an error names a missing secret, never a value sent. */
export function presetInstall(id: string, body: unknown): PresetInstall {
  const preset = mcpPreset(id);
  if (!preset) return { ok: false, status: 404, error: `No MCP preset "${id}".` };
  const record = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const secrets = record.secrets && typeof record.secrets === "object" && !Array.isArray(record.secrets) ? record.secrets as Record<string, unknown> : {};
  const name = typeof record.name === "string" && record.name.trim() ? record.name.trim() : preset.id;
  const built = mcpPresetEntry(preset, secrets);
  if (!built.ok) {
    const label = preset.secrets.find((secret) => secret.name === built.missing)?.label ?? built.missing;
    return { ok: false, status: 400, error: `${preset.name} needs its ${label}.` };
  }
  const parsed = parseMcpServerMutation(name, built.entry);
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  return { ok: true, name, server: parsed.server };
}
