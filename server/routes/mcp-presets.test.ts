import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { MCP_PRESETS, mcpPresetEntry } from "../../shared/mcp-presets.ts";
import { DATA_DIR, type AppConfig } from "../config.ts";
import { json, readBody } from "../harness/http.ts";
import type { TeamConnectionsHost } from "../host/team-connections-host.ts";
import { createMcpConfig } from "../host/mcp-config.ts";
import { McpOAuthManager } from "../mcp-oauth.ts";
import { listMcpServers, parseMcpServerMutation } from "../mcp-registry.ts";
import { createMcpServerRoutes } from "./mcp-servers.ts";
import { dispatchRoutes } from "./table.ts";

const SECRET = "sk-preset-secret-7f3a9c2e1b4d";

let server: Server | undefined;
afterEach(async () => {
  const active = server;
  server = undefined;
  if (active) await new Promise<void>((resolve, reject) => active.close((error) => error ? reject(error) : resolve()));
});

async function serve() {
  const cfg: Pick<AppConfig, "mcpServers"> = { mcpServers: {} };
  let busy = false;
  const mcpOAuth = new McpOAuthManager({ file: join(DATA_DIR, "mcp-preset-oauth.json") });
  const teamConnections = { personMcp: () => [], people: {} as TeamConnectionsHost["people"] };
  const mcpServerResponse = () => ({ servers: listMcpServers(cfg.mcpServers) });
  const sessions = { isLive: () => true };
  const config = createMcpConfig({
    cfg, sessions, mcpOAuth, teamConnections, cloudHome: null, fallbackPublicUrl: null,
    mcpConfigBusy: { get: () => busy, set: (value) => { busy = value; } },
    mcpServerResponse, mcpPolicyRefusal: () => undefined,
    persistMcpServers: (next) => { cfg.mcpServers = next; },
    savedCustomDomain: () => null, changed: () => {},
  });
  const route = createMcpServerRoutes({
    cfg, bot: () => null, sessions, mcpOAuth, teamConnections, cloudHome: null, fallbackPublicUrl: null,
    mcpServerResponse, savedCustomDomain: () => null, config,
  });
  const active = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    await dispatchRoutes([route], {
      req, res, url, path: url.pathname, method: req.method ?? "GET",
      auth: { kind: "loopback", scopes: ["admin", "client"] }, json, readBody,
    });
  });
  server = active;
  await new Promise<void>((ready) => active.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(active.address() as AddressInfo).port}`;
  const install = (id: string, body: unknown) => fetch(`${base}/api/mcp/presets/${id}/install`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return { cfg, base, install };
}

describe("MCP presets", () => {
  it("are each a valid, uniquely named server entry once their secrets are filled in", () => {
    expect(new Set(MCP_PRESETS.map((preset) => preset.id)).size).toBe(MCP_PRESETS.length);
    for (const preset of MCP_PRESETS) {
      expect(preset.id).toMatch(/^[a-z][a-z0-9-]{0,31}$/);
      expect(preset.docs).toMatch(/^https:\/\//);
      if (preset.transport === "http") {
        expect(new URL(preset.url).protocol).toBe("https:");
        expect(new URL(preset.url).search).toBe("");
      }
      const secrets = Object.fromEntries(preset.secrets.map((secret) => [secret.name, SECRET]));
      const built = mcpPresetEntry(preset, secrets);
      expect(built.ok).toBe(true);
      if (!built.ok) continue;
      expect(built.entry.enabled).toBe(false);
      expect(parseMcpServerMutation(preset.id, built.entry).ok).toBe(true);
    }
  });

  it("lists presets with secret names only", async () => {
    const { base } = await serve();
    const response = await fetch(`${base}/api/mcp/presets`);
    expect(response.status).toBe(200);
    const body = await response.json() as { presets: Array<{ id: string; secrets: Array<{ name: string }> }> };
    expect(body.presets.map((preset) => preset.id)).toEqual(["supabase", "github", "meta-ads", "google-ads", "brave-search", "tavily"]);
    expect(body.presets.find((preset) => preset.id === "brave-search")!.secrets.map((secret) => secret.name)).toEqual(["BRAVE_API_KEY"]);
  });

  it("installs a remote preset off, with its key in a header, and never sends the key back", async () => {
    const { cfg, install } = await serve();
    const response = await install("github", { secrets: { GITHUB_PAT: SECRET } });
    const text = await response.text();
    expect(response.status).toBe(201);
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).servers).toEqual([expect.objectContaining({ name: "github", enabled: false, headerKeys: ["Authorization"] })]);
    expect(cfg.mcpServers?.github).toEqual({ type: "http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: `Bearer ${SECRET}` }, enabled: false });
  });

  it("installs a command preset with its key in the environment", async () => {
    const { cfg, install } = await serve();
    const response = await install("brave-search", { secrets: { BRAVE_API_KEY: SECRET }, name: "brave" });
    expect(response.status).toBe(201);
    expect(await response.text()).not.toContain(SECRET);
    expect(cfg.mcpServers?.brave).toMatchObject({ command: "npx", env: { BRAVE_API_KEY: SECRET }, enabled: false });
  });

  it("refuses a missing key, an unknown preset and a taken name without echoing what was sent", async () => {
    const { install } = await serve();
    const missing = await install("tavily", { secrets: { OTHER: SECRET } });
    expect(missing.status).toBe(400);
    expect(await missing.text()).not.toContain(SECRET);
    expect((await install("nope", { secrets: {} })).status).toBe(404);
    expect((await install("supabase", { secrets: { SUPABASE_ACCESS_TOKEN: SECRET } })).status).toBe(201);
    const again = await install("supabase", { secrets: { SUPABASE_ACCESS_TOKEN: SECRET } });
    expect(again.status).toBe(409);
    expect(await again.text()).not.toContain(SECRET);
  });

  it("installs a sign-in preset with no secrets", async () => {
    const { cfg, install } = await serve();
    expect((await install("meta-ads", {})).status).toBe(201);
    expect(cfg.mcpServers?.["meta-ads"]).toMatchObject({ url: "https://meta-ads.mcp.pipeboard.co/", enabled: false });
  });
});
