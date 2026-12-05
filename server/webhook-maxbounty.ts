import { mkdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";

import type { AlertInput } from "../shared/alerts.ts";
import { writeFileAtomic } from "./atomic.ts";
import { bearerSecret, json, readRawBody, type IngressDoor } from "./webhook-ingress.ts";
import type { WebhookManager } from "./webhooks.ts";

export const MAXBOUNTY_POSTBACKS_FILE = "maxbounty-postbacks.json";
export const MAX_REMEMBERED_POSTBACKS = 5_000;
const MAX_POSTBACK_BODY_BYTES = 32 * 1024;
const MAX_FIELD_CHARS = 200;
const MAX_EXTRA_FIELDS = 20;
const PATH = /^\/hooks\/(wh_[A-Za-z0-9_-]+)\/maxbounty(?:\/([^/]+))?$/;
const SECRET_PARAMS = new Set(["secret", "key", "token"]);
const ALIASES = {
  offerId: ["offer_id", "offid", "offerid", "oid"],
  payout: ["payout", "rate", "amount", "commission"],
  txid: ["txid", "conversion_id", "transaction_id", "tid"],
  ip: ["ip"],
} as const;
const SUB_IDS = [1, 2, 3, 4, 5].map((n) => [`s${n}`, [`s${n}`, `sub${n}`, `subid${n}`]] as const);

export interface MaxBountyConversion {
  offerId?: string;
  payout?: string;
  txid?: string;
  ip?: string;
  subIds: Record<string, string>;
  /** Every other parameter sent, minus anything named like a secret. */
  extra: Record<string, string>;
}

export interface MaxBountyDoorDeps {
  webhooks: Pick<WebhookManager, "authorize" | "receive" | "recordUnauthorized">;
  dataDir: string;
  alert: (input: Required<AlertInput>) => { alertId?: string };
  claimRequest?: () => () => void;
}

/** A macro MaxBounty left unreplaced arrives as itself, e.g. `#S3#`: that is no value. */
const real = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim().slice(0, MAX_FIELD_CHARS);
  return trimmed && !/^#[A-Z0-9_]+#$/i.test(trimmed) ? trimmed : undefined;
};

export function parseConversion(params: Record<string, string>): MaxBountyConversion {
  const lower = new Map(Object.entries(params).map(([key, value]) => [key.toLowerCase(), value]));
  const used = new Set<string>();
  const pick = (names: readonly string[]) => {
    for (const name of names) {
      const value = real(lower.get(name));
      if (lower.has(name)) used.add(name);
      if (value) return value;
    }
    return undefined;
  };
  const conversion: MaxBountyConversion = { subIds: {}, extra: {} };
  for (const field of Object.keys(ALIASES) as Array<keyof typeof ALIASES>) {
    const value = pick(ALIASES[field]);
    if (value) conversion[field] = value;
  }
  for (const [name, aliases] of SUB_IDS) {
    const value = pick(aliases);
    if (value) conversion.subIds[name] = value;
  }
  for (const [key, value] of lower) {
    if (used.has(key) || SECRET_PARAMS.has(key) || Object.keys(conversion.extra).length >= MAX_EXTRA_FIELDS) continue;
    const kept = real(value);
    if (kept) conversion.extra[key.slice(0, 64)] = kept;
  }
  return conversion;
}

/** `$12.50` for a number; anything else as sent, so an odd payout is still shown rather than lost. */
export function formatPayout(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/^\$/, "").replace(/,/g, "").trim();
  const amount = Number(cleaned);
  if (cleaned && Number.isFinite(amount)) return `$${amount.toFixed(2)}`;
  return raw;
}

export function conversionAlert(conversion: MaxBountyConversion): Required<AlertInput> {
  const payout = formatPayout(conversion.payout);
  const title = `MaxBounty conversion: offer ${conversion.offerId ?? "unknown"}${payout ? ` ${payout}` : ""}`;
  const subIds = Object.entries(conversion.subIds).map(([name, value]) => `${name}=${value}`);
  const body = [
    `Offer: ${conversion.offerId ?? "unknown"}`,
    payout && `Payout: ${payout}`,
    conversion.txid && `Conversion ID: ${conversion.txid}`,
    subIds.length ? `Sub IDs: ${subIds.join(", ")}` : "Sub IDs: none",
    conversion.ip && `IP: ${conversion.ip}`,
    ...Object.entries(conversion.extra).map(([key, value]) => `${key}: ${value}`),
  ].filter(Boolean).join("\n");
  return {
    source: "maxbounty",
    severity: "info",
    title,
    body,
    tags: ["maxbounty", ...(conversion.offerId ? [`offer:${conversion.offerId}`] : [])],
  };
}

/** Conversion ids already turned into an alert, per webhook, oldest dropped past the cap. */
export function openPostbackLedger(file: string, cap = MAX_REMEMBERED_POSTBACKS) {
  let seen: string[] = [];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { seen?: unknown };
    if (Array.isArray(parsed.seen)) seen = parsed.seen.filter((key): key is string => typeof key === "string").slice(-cap);
  } catch {}
  const known = new Set(seen);
  return {
    has: (key: string) => known.has(key),
    add(key: string): void {
      seen.push(key);
      known.add(key);
      if (seen.length > cap) for (const gone of seen.splice(0, seen.length - cap)) known.delete(gone);
      mkdirSync(dirname(file), { recursive: true });
      writeFileAtomic(file, `${JSON.stringify({ version: 1, seen })}\n`, { mode: 0o600 });
    },
  };
}

function formFields(raw: string, contentType: string): Record<string, string> {
  if (!raw.trim()) return {};
  if (contentType.includes("json")) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed).filter(([, value]) => ["string", "number"].includes(typeof value)).map(([key, value]) => [key, String(value)]));
    } catch {
      throw Object.assign(new Error("Invalid JSON postback body"), { status: 400 });
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

const UNKNOWN = (res: ServerResponse) => json(res, 404, { error: "Unknown webhook endpoint" });

/** MaxBounty's server-to-server postback: GET or POST to /hooks/<endpoint>/maxbounty/<secret> with its macros as query or
 * form fields. A wrong secret is answered exactly as an unknown endpoint. */
export function createMaxBountyDoor(deps: MaxBountyDoorDeps): IngressDoor {
  let ledger: ReturnType<typeof openPostbackLedger> | undefined;
  return async (req, res, url) => {
    const match = PATH.exec(url.pathname);
    if (!match) return false;
    const endpointId = match[1]!;
    let secret = "";
    try {
      secret = (match[2] ? decodeURIComponent(match[2]) : "") || bearerSecret(req);
    } catch {}
    if (!deps.webhooks.authorize(endpointId, secret)) {
      req.resume();
      deps.webhooks.recordUnauthorized(endpointId, { eventName: "maxbounty.conversion" });
      UNKNOWN(res);
      return true;
    }
    if (req.method !== "GET" && req.method !== "POST") {
      req.resume();
      res.setHeader("allow", "GET, POST");
      json(res, 405, { error: "MaxBounty postbacks use GET or POST" });
      return true;
    }
    const release = deps.claimRequest?.();
    try {
      json(res, 200, await accept(req, url, endpointId, secret));
    } catch (error) {
      const status = (error as { status?: number }).status ?? 500;
      json(res, status, { error: error instanceof Error ? error.message : String(error) });
    } finally {
      release?.();
    }
    return true;
  };

  async function accept(req: IncomingMessage, url: URL, endpointId: string, secret: string) {
    const contentType = (req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    const body = req.method === "POST" ? formFields(await readRawBody(req, MAX_POSTBACK_BODY_BYTES), contentType) : {};
    const conversion = parseConversion({ ...Object.fromEntries(url.searchParams), ...body });
    ledger ??= openPostbackLedger(join(deps.dataDir, MAXBOUNTY_POSTBACKS_FILE));
    const key = conversion.txid ? `${endpointId}:${conversion.txid}` : undefined;
    if (key && ledger.has(key)) return { ok: true, duplicate: true };
    const { alertId } = deps.alert(conversionAlert(conversion));
    if (key) ledger.add(key);
    const payload = { offer_id: conversion.offerId ?? null, payout: formatPayout(conversion.payout) ?? null, txid: conversion.txid ?? null,
      ip: conversion.ip ?? null, ...conversion.subIds, ...conversion.extra };
    let bot: string;
    try {
      const result = await deps.webhooks.receive(endpointId, secret, {
        payload, eventName: "maxbounty.conversion", contentType: contentType || "application/x-www-form-urlencoded",
        userAgent: req.headers["user-agent"], ...(conversion.txid ? { deliveryId: `maxbounty-${conversion.txid}` } : {}),
      });
      bot = result.ignored ? "ignored" : result.captured ? "captured" : "woken";
    } catch (error) {
      bot = error instanceof Error ? error.message : "not woken";
    }
    return { ok: true, duplicate: false, ...(alertId ? { alertId } : {}), bot };
  }
}

/** Doors tried in order; the first that answers wins. */
export function chainDoors(...doors: Array<IngressDoor | undefined>): IngressDoor {
  return async (req, res, url) => {
    for (const door of doors) if (door && await door(req, res, url)) return true;
    return false;
  };
}
