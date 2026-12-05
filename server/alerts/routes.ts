import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Alert, AlertInput, AlertsChangedFrame } from "../../shared/alerts.ts";
import { json, readBody } from "../harness/http.ts";
import { PASS, type RouteHandler } from "../routes/pass.ts";
import { decide, isSeverity, parseAlertInput, parseRuleInput } from "./rules.ts";
import type { AlertStore } from "./store.ts";

export const ALERT_INGEST_PATH = "/api/alerts/ingest";
export const ALERT_BODY_LIMIT_BYTES = 128 * 1024;

export interface AlertRoutesDeps {
  store: AlertStore;
  /** Sends a live frame to the app's admin pages. */
  announce: (frame: AlertsChangedFrame) => void;
}

export type AlertArrival = { status: 201; body: { alert: Alert } } | { status: 202; body: { muted: true; ruleId?: string } };

export function receiveAlert(deps: AlertRoutesDeps, input: Required<AlertInput>): AlertArrival {
  const decision = decide(deps.store.rules(), input);
  if (decision.action === "mute") return { status: 202, body: { muted: true, ...(decision.ruleId ? { ruleId: decision.ruleId } : {}) } };
  const alert = deps.store.add(input, decision.ruleId);
  const { id, title, body, severity, source } = alert;
  deps.announce({ kind: "alerts.changed", unread: deps.store.unread(), ...(decision.action === "notify" ? { notify: { id, title, body, severity, source } } : {}) });
  return { status: 201, body: { alert } };
}

async function readAlertBody(req: IncomingMessage): Promise<{ ok: true; body: unknown } | { ok: false; status: number; error: string }> {
  try {
    return { ok: true, body: await readBody(req, ALERT_BODY_LIMIT_BYTES) };
  } catch (error) {
    const status = (error as { status?: number }).status;
    return { ok: false, status: status === 413 ? 413 : 400, error: error instanceof Error ? error.message : "unreadable body" };
  }
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Comparing fixed-length digests keeps the token's length out of the timing too. */
export function ingestTokenMatches(header: string | undefined, token: string): boolean {
  const presented = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "")?.[1];
  return Boolean(presented) && timingSafeEqual(digest(presented!), digest(token));
}

/**
 * The one alert route outside the app's sign-in: it runs before the auth gate, and its only credential is the shared
 * token in OMB_ALERTS_INGEST_TOKEN. With no token set the route does not exist (404), so a server never accepts
 * unauthenticated writes by default. True when it answered.
 */
export function createAlertIngest(deps: AlertRoutesDeps & { token: () => string | undefined }) {
  return async (req: IncomingMessage, res: ServerResponse, path: string, method: string): Promise<boolean> => {
    if (path !== ALERT_INGEST_PATH) return false;
    const token = deps.token()?.trim();
    if (!token) { req.resume(); json(res, 404, { error: "Not found" }); return true; }
    if (method !== "POST") { req.resume(); res.setHeader("allow", "POST"); json(res, 405, { error: "Use POST." }); return true; }
    if (!ingestTokenMatches(req.headers.authorization, token)) {
      req.resume();
      res.setHeader("www-authenticate", "Bearer");
      json(res, 401, { error: "A valid Authorization: Bearer token is required." });
      return true;
    }
    const read = await readAlertBody(req);
    if (!read.ok) { json(res, read.status, { error: read.error }); return true; }
    const parsed = parseAlertInput(read.body);
    if (!parsed.ok) { json(res, 400, { error: parsed.error }); return true; }
    const arrival = receiveAlert(deps, parsed.value);
    json(res, arrival.status, arrival.body);
    return true;
  };
}

/** The app's own alert routes, behind the auth gate like every other /api route. */
export function createAlertRoutes(deps: AlertRoutesDeps): RouteHandler {
  const changed = () => deps.announce({ kind: "alerts.changed", unread: deps.store.unread() });
  return async ({ req, res, url, path, method, json: send }) => {
    if (path === "/api/alerts") {
      if (method === "GET") {
        const severity = (url.searchParams.get("severity") ?? "").split(",").map((one) => one.trim()).filter(Boolean);
        if (!severity.every(isSeverity)) return send(res, 400, { error: "severity must be info, warning or critical." });
        const unreadParam = url.searchParams.get("unread");
        const limit = Number(url.searchParams.get("limit") ?? "") || undefined;
        const alerts = deps.store.list({ unread: unreadParam === "1" || unreadParam === "true", severity, limit });
        return send(res, 200, { alerts, unread: deps.store.unread() });
      }
      if (method === "POST") {
        const read = await readAlertBody(req);
        if (!read.ok) return send(res, read.status, { error: read.error });
        const parsed = parseAlertInput(read.body);
        if (!parsed.ok) return send(res, 400, { error: parsed.error });
        const arrival = receiveAlert(deps, parsed.value);
        return send(res, arrival.status, arrival.body);
      }
      return PASS;
    }
    if (path === "/api/alerts/read-all" && method === "POST") {
      const marked = deps.store.markAllRead();
      if (marked) changed();
      return send(res, 200, { marked, unread: deps.store.unread() });
    }
    const one = /^\/api\/alerts\/([\w-]+)(\/read)?$/.exec(path);
    if (one && one[1] !== "ingest") {
      const [, id, read] = one;
      if (read && method === "POST") {
        const before = deps.store.unread();
        const alert = deps.store.markRead(id!);
        if (!alert) return send(res, 404, { error: "No such alert." });
        if (deps.store.unread() !== before) changed();
        return send(res, 200, { alert });
      }
      if (!read && method === "DELETE") {
        if (!deps.store.remove(id!)) return send(res, 404, { error: "No such alert." });
        changed();
        return send(res, 200, { ok: true });
      }
      return PASS;
    }
    if (path === "/api/alert-rules") {
      if (method === "GET") return send(res, 200, { rules: deps.store.rules() });
      if (method !== "POST") return PASS;
      const read = await readAlertBody(req);
      if (!read.ok) return send(res, read.status, { error: read.error });
      const parsed = parseRuleInput(read.body);
      if (!parsed.ok) return send(res, 400, { error: parsed.error });
      return send(res, 201, { rule: deps.store.addRule(parsed.value) });
    }
    const rule = /^\/api\/alert-rules\/([\w-]+)$/.exec(path);
    if (!rule) return PASS;
    if (method === "PUT") {
      const read = await readAlertBody(req);
      if (!read.ok) return send(res, read.status, { error: read.error });
      const parsed = parseRuleInput(read.body);
      if (!parsed.ok) return send(res, 400, { error: parsed.error });
      const replaced = deps.store.replaceRule(rule[1]!, parsed.value);
      return replaced ? send(res, 200, { rule: replaced }) : send(res, 404, { error: "No such rule." });
    }
    if (method === "DELETE") return deps.store.removeRule(rule[1]!) ? send(res, 200, { ok: true }) : send(res, 404, { error: "No such rule." });
    return PASS;
  };
}
