import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AlertInput, AlertRule, AlertsChangedFrame } from "../../shared/alerts.ts";
import { json, readBody } from "../harness/http.ts";
import { dispatchRoutes } from "../routes/pass.ts";
import { createAlertsHost } from "./host.ts";
import { decide, parseAlertInput, parseRuleInput, ruleMatches } from "./rules.ts";
import { ALERTS_FILE, MAX_STORED_ALERTS, openAlertStore } from "./store.ts";

const folders: string[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "omb-alerts-"));
  folders.push(dir);
  return dir;
}

const alert = (over: Partial<Required<AlertInput>> = {}): Required<AlertInput> =>
  ({ source: "grafana", severity: "warning", title: "Disk almost full", body: "db-1 is at 91%", tags: ["db", "prod"], ...over });
const rule = (over: Partial<AlertRule> = {}): AlertRule => ({ id: "r1", name: "Rule", enabled: true, match: {}, action: "inbox", ...over });

describe("rule matching", () => {
  it("matches every alert with no conditions", () => {
    expect(ruleMatches({}, alert())).toBe(true);
  });

  it("matches source and tag ignoring case", () => {
    expect(ruleMatches({ source: "GRAFANA" }, alert())).toBe(true);
    expect(ruleMatches({ source: "sentry" }, alert())).toBe(false);
    expect(ruleMatches({ tag: "PROD" }, alert())).toBe(true);
    expect(ruleMatches({ tag: "staging" }, alert())).toBe(false);
  });

  it("treats minSeverity as this or higher", () => {
    expect(ruleMatches({ minSeverity: "info" }, alert({ severity: "warning" }))).toBe(true);
    expect(ruleMatches({ minSeverity: "warning" }, alert({ severity: "warning" }))).toBe(true);
    expect(ruleMatches({ minSeverity: "critical" }, alert({ severity: "warning" }))).toBe(false);
  });

  it("looks for textContains in the title and the body", () => {
    expect(ruleMatches({ textContains: "disk" }, alert())).toBe(true);
    expect(ruleMatches({ textContains: "DB-1" }, alert())).toBe(true);
    expect(ruleMatches({ textContains: "cpu" }, alert())).toBe(false);
  });

  it("needs every condition given", () => {
    expect(ruleMatches({ source: "grafana", minSeverity: "critical" }, alert())).toBe(false);
    expect(ruleMatches({ source: "grafana", tag: "db", textContains: "full", minSeverity: "warning" }, alert())).toBe(true);
  });

  it("uses the first enabled matching rule, in order, and defaults to the inbox", () => {
    const rules = [
      rule({ id: "off", enabled: false, action: "mute" }),
      rule({ id: "other", match: { source: "sentry" }, action: "mute" }),
      rule({ id: "loud", match: { tag: "prod" }, action: "notify" }),
      rule({ id: "later", action: "mute" }),
    ];
    expect(decide(rules, alert())).toEqual({ action: "notify", ruleId: "loud" });
    expect(decide(rules.slice(0, 2), alert())).toEqual({ action: "inbox" });
  });
});

describe("input validation", () => {
  it("refuses a missing source or title, a wrong severity and wrong types", () => {
    expect(parseAlertInput(null).ok).toBe(false);
    expect(parseAlertInput({ severity: "info", title: "x" }).ok).toBe(false);
    expect(parseAlertInput({ source: "s", severity: "info", title: "  " }).ok).toBe(false);
    expect(parseAlertInput({ source: "s", severity: "fatal", title: "x" }).ok).toBe(false);
    expect(parseAlertInput({ source: "s", severity: "info", title: "x", body: 4 }).ok).toBe(false);
    expect(parseAlertInput({ source: "s", severity: "info", title: "x", tags: "prod" }).ok).toBe(false);
    expect(parseAlertInput({ source: "s", severity: "info", title: "x", tags: [1] }).ok).toBe(false);
  });

  it("caps title at 200, body at 8000 and tags at 100, deduplicating tags", () => {
    const parsed = parseAlertInput({
      source: "s", severity: "info", title: "t".repeat(500), body: "b".repeat(9000),
      tags: ["A", "a", " ", ...Array.from({ length: 150 }, (_, i) => `tag-${i}`)],
    });
    if (!parsed.ok) throw new Error(parsed.error);
    expect(Array.from(parsed.value.title)).toHaveLength(200);
    expect(parsed.value.title.endsWith("…")).toBe(true);
    expect(Array.from(parsed.value.body)).toHaveLength(8000);
    expect(parsed.value.tags).toHaveLength(100);
    expect(parsed.value.tags[0]).toBe("A");
    expect(parsed.value.tags[1]).toBe("tag-0");
  });

  it("validates rules", () => {
    expect(parseRuleInput({ name: "x", action: "explode" }).ok).toBe(false);
    expect(parseRuleInput({ name: "", action: "mute" }).ok).toBe(false);
    expect(parseRuleInput({ name: "x", action: "mute", match: { minSeverity: "huge" } }).ok).toBe(false);
    expect(parseRuleInput({ name: "x", action: "mute", match: { source: " ", tag: "prod" } }))
      .toEqual({ ok: true, value: { name: "x", enabled: true, action: "mute", match: { tag: "prod" } } });
  });
});

describe("the alert store", () => {
  it("keeps alerts, read marks and rules across a re-open", () => {
    const dir = folder();
    const path = join(dir, ALERTS_FILE);
    const first = openAlertStore(path);
    const kept = first.add(alert({ title: "one" }));
    first.add(alert({ title: "two", severity: "critical" }), "r9");
    first.markRead(kept.id);
    const saved = first.addRule({ name: "Mute staging", enabled: true, match: { tag: "staging" }, action: "mute" });

    const again = openAlertStore(path);
    expect(again.list().map((one) => [one.title, one.read, one.ruleId])).toEqual([["two", false, "r9"], ["one", true, undefined]]);
    expect(again.unread()).toBe(1);
    expect(again.rules()).toEqual([saved]);
    expect(again.list({ unread: true }).map((one) => one.title)).toEqual(["two"]);
    expect(again.list({ severity: ["critical"] }).map((one) => one.title)).toEqual(["two"]);

    again.markAllRead();
    again.removeRule(saved.id);
    expect(openAlertStore(path).unread()).toBe(0);
    expect(openAlertStore(path).rules()).toEqual([]);
  });

  it("drops the oldest past its cap", () => {
    const path = join(folder(), ALERTS_FILE);
    const full = Array.from({ length: MAX_STORED_ALERTS }, (_, i) => ({ ...alert({ title: `n${i}` }), id: `a${i}`, createdAt: i, read: false }));
    writeFileSync(path, JSON.stringify({ version: 1, alerts: full, rules: [] }));
    const store = openAlertStore(path);
    store.add(alert({ title: "newest" }));
    const all = store.list({ limit: 1000 });
    expect(all[0]!.title).toBe("newest");
    expect(store.list({ limit: 1000 }).some((one) => one.id === `a${MAX_STORED_ALERTS - 1}`)).toBe(false);
    expect(JSON.parse(readFileSync(store.path, "utf8")).alerts).toHaveLength(MAX_STORED_ALERTS);
  });

  it("sets an unreadable file aside and starts empty", () => {
    const dir = folder();
    writeFileSync(join(dir, ALERTS_FILE), "{not json");
    expect(openAlertStore(join(dir, ALERTS_FILE)).list()).toEqual([]);
  });
});

async function serve(token: string | undefined) {
  const dir = folder();
  const frames: AlertsChangedFrame[] = [];
  const host = createAlertsHost({ dataDir: dir, broadcast: (frame) => frames.push(frame), ingestToken: () => token });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const method = req.method ?? "GET";
    if (await host.ingest(req, res, url.pathname, method)) return;
    // Stands in for the app's auth gate: only requests carrying the app's own session reach the authenticated routes.
    if (req.headers["x-test-session"] !== "yes") return json(res, 401, { error: "gate" });
    const handled = await dispatchRoutes([host.routes], { req, res, url, path: url.pathname, method, auth: { kind: "loopback", scopes: ["admin", "client"] }, json, readBody });
    if (!handled) json(res, 404, { error: "unrouted" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const ingest = (body: unknown, authorization?: string) => fetch(`${base}/api/alerts/ingest`, {
    method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) }, body: JSON.stringify(body),
  });
  const app = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { "content-type": "application/json", "x-test-session": "yes" } });
  return { base, frames, host, ingest, app };
}

describe("POST /api/alerts/ingest", () => {
  const body = { source: "grafana", severity: "critical", title: "API down", body: "5xx everywhere", tags: ["prod"] };

  it("does not exist when no token is configured", async () => {
    const { ingest, host } = await serve(undefined);
    expect((await ingest(body, "Bearer anything")).status).toBe(404);
    expect((await ingest(body)).status).toBe(404);
    expect(host.store.list()).toEqual([]);
  });

  it("refuses a missing or wrong token", async () => {
    const { ingest, host } = await serve("s3cret-token");
    expect((await ingest(body)).status).toBe(401);
    expect((await ingest(body, "Bearer wrong")).status).toBe(401);
    expect((await ingest(body, "Bearer s3cret-token-longer")).status).toBe(401);
    expect((await ingest(body, "Basic s3cret-token")).status).toBe(401);
    expect(host.store.list()).toEqual([]);
  });

  it("stores an alert with the right token and tells the app", async () => {
    const { ingest, host, frames } = await serve("s3cret-token");
    const res = await ingest(body, "Bearer s3cret-token");
    expect(res.status).toBe(201);
    const { alert: stored } = await res.json() as { alert: { id: string; read: boolean } };
    expect(stored.read).toBe(false);
    expect(host.store.list().map((one) => one.id)).toEqual([stored.id]);
    expect(frames).toEqual([{ kind: "alerts.changed", unread: 1 }]);
  });

  it("refuses an invalid body and an oversized one", async () => {
    const { ingest } = await serve("t");
    expect((await ingest({ ...body, severity: "fatal" }, "Bearer t")).status).toBe(400);
    expect((await ingest({ ...body, title: "" }, "Bearer t")).status).toBe(400);
    expect((await ingest({ ...body, body: "x".repeat(200_000) }, "Bearer t")).status).toBe(413);
  });

  it("drops an alert a mute rule matches, and raises one a notify rule matches", async () => {
    const { ingest, host, frames } = await serve("t");
    const mute = host.store.addRule({ name: "Quiet staging", enabled: true, match: { tag: "staging" }, action: "mute" });
    const loud = host.store.addRule({ name: "Page on critical", enabled: true, match: { minSeverity: "critical" }, action: "notify" });
    const muted = await ingest({ ...body, tags: ["staging"] }, "Bearer t");
    expect(muted.status).toBe(202);
    expect(await muted.json()).toEqual({ muted: true, ruleId: mute.id });
    expect(host.store.list()).toEqual([]);

    const raised = await ingest(body, "Bearer t");
    expect(raised.status).toBe(201);
    const { alert: stored } = await raised.json() as { alert: { id: string; ruleId?: string } };
    expect(stored.ruleId).toBe(loud.id);
    expect(frames.at(-1)).toEqual({ kind: "alerts.changed", unread: 1, notify: { id: stored.id, title: "API down", body: "5xx everywhere", severity: "critical", source: "grafana" } });
  });
});

describe("the app's alert routes", () => {
  it("lists with filters, marks read, marks all read and deletes", async () => {
    const { app } = await serve(undefined);
    for (const [title, severity] of [["a", "info"], ["b", "critical"], ["c", "warning"]] as const) {
      expect((await app("/api/alerts", { method: "POST", body: JSON.stringify({ source: "test", severity, title }) })).status).toBe(201);
    }
    const list = async (query = "") => (await (await app(`/api/alerts${query}`)).json()) as { alerts: Array<{ id: string; title: string }>; unread: number };
    expect((await list()).alerts.map((one) => one.title)).toEqual(["c", "b", "a"]);
    expect((await list("?severity=critical")).alerts.map((one) => one.title)).toEqual(["b"]);
    expect((await app("/api/alerts?severity=loud")).status).toBe(400);

    const b = (await list("?severity=critical")).alerts[0]!;
    expect((await app(`/api/alerts/${b.id}/read`, { method: "POST" })).status).toBe(200);
    expect((await list("?unread=1")).alerts.map((one) => one.title)).toEqual(["c", "a"]);

    expect(await (await app("/api/alerts/read-all", { method: "POST" })).json()).toEqual({ marked: 2, unread: 0 });
    expect((await app(`/api/alerts/${b.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await app(`/api/alerts/${b.id}`, { method: "DELETE" })).status).toBe(404);
    expect((await list()).alerts.map((one) => one.title)).toEqual(["c", "a"]);
  });

  it("creates, edits, toggles and deletes rules", async () => {
    const { app } = await serve(undefined);
    const created = await app("/api/alert-rules", { method: "POST", body: JSON.stringify({ name: "Mute CI", action: "mute", match: { source: "ci" } }) });
    expect(created.status).toBe(201);
    const { rule: made } = await created.json() as { rule: AlertRule };
    expect((await app("/api/alert-rules", { method: "POST", body: JSON.stringify({ name: "x", action: "nope" }) })).status).toBe(400);

    const put = await app(`/api/alert-rules/${made.id}`, { method: "PUT", body: JSON.stringify({ ...made, enabled: false }) });
    expect(((await put.json()) as { rule: AlertRule }).rule).toEqual({ ...made, enabled: false });
    expect(((await (await app("/api/alert-rules")).json()) as { rules: AlertRule[] }).rules).toEqual([{ ...made, enabled: false }]);
    expect((await app("/api/alert-rules/missing", { method: "PUT", body: JSON.stringify({ name: "x", action: "mute" }) })).status).toBe(404);
    expect((await app(`/api/alert-rules/${made.id}`, { method: "DELETE" })).status).toBe(200);
    expect(((await (await app("/api/alert-rules")).json()) as { rules: AlertRule[] }).rules).toEqual([]);
  });

  it("are not reachable with only the ingest token", async () => {
    const { base } = await serve("t");
    expect((await fetch(`${base}/api/alerts`, { headers: { authorization: "Bearer t" } })).status).toBe(401);
  });
});
