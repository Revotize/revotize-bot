import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { maxBountyPostbackUrl } from "../shared/maxbounty.ts";
import { createAlertsHost } from "./alerts/host.ts";
import { webhookAddress } from "./webhook-address.ts";
import { listenWebhookIngress, type WebhookIngress } from "./webhook-ingress.ts";
import { conversionAlert, createMaxBountyDoor, formatPayout, MAX_REMEMBERED_POSTBACKS, MAXBOUNTY_POSTBACKS_FILE, openPostbackLedger, parseConversion } from "./webhook-maxbounty.ts";
import { WebhookManager } from "./webhooks.ts";

let dir: string;
let manager: WebhookManager;
let ingress: WebhookIngress;
let alerts: ReturnType<typeof createAlertsHost>;
let endpointId: string;
let secret: string;
let webhookId: string;
const queued: Array<{ prompt: string; deliveryId: string }> = [];
const frames: unknown[] = [];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "omb-maxbounty-"));
  queued.length = 0;
  frames.length = 0;
  manager = new WebhookManager({
    file: join(dir, "webhooks.json"),
    botState: () => "ready",
    enqueue: (input) => { queued.push(input); return { id: `run-${queued.length}` }; },
  });
  const created = manager.create({ name: "MaxBounty", prompt: "Log the conversion.", botId: "bot-1" });
  ({ endpointId, id: webhookId } = created.webhook);
  secret = created.secret;
  alerts = createAlertsHost({ dataDir: dir, broadcast: (frame) => frames.push(frame) });
  const door = createMaxBountyDoor({
    webhooks: manager,
    dataDir: dir,
    alert: (input) => { const arrival = alerts.receive(input); return "alert" in arrival.body ? { alertId: arrival.body.alert.id } : {}; },
  });
  ingress = await listenWebhookIngress(manager, { port: 0, door });
});

afterEach(async () => {
  await new Promise<void>((resolve) => ingress.server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

const postbackUrl = (query: string, key = secret, endpoint = endpointId) =>
  `${ingress.baseUrl}/hooks/${endpoint}/maxbounty/${encodeURIComponent(key)}${query ? `?${query}` : ""}`;

describe("MaxBounty postback ingress", () => {
  it("answers a wrong secret or unknown endpoint with the same 404, creating nothing", async () => {
    const wrong = await fetch(postbackUrl("offid=1&rate=2&txid=t1", "whsec_wrong"));
    const unknown = await fetch(postbackUrl("offid=1&rate=2&txid=t1", secret, "wh_nobodyhere"));
    const missing = await fetch(`${ingress.baseUrl}/hooks/${endpointId}/maxbounty?offid=1`);
    for (const response of [wrong, unknown, missing]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Unknown webhook endpoint" });
    }
    expect(alerts.store.list()).toEqual([]);
    expect(queued).toEqual([]);
  });

  it("turns a GET postback into an alert and wakes the bound bot", async () => {
    const response = await fetch(postbackUrl("offid=4321&rate=12.5&txid=abc123&s1=fb&s2=adset9&s3=%23S3%23&ip=1.2.3.4"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, duplicate: false, bot: "woken" });
    const [alert] = alerts.store.list();
    expect(alert).toMatchObject({ source: "maxbounty", severity: "info", title: "MaxBounty conversion: offer 4321 $12.50", tags: ["maxbounty", "offer:4321"] });
    expect(alert!.body).toContain("Sub IDs: s1=fb, s2=adset9");
    expect(alert!.body).toContain("Conversion ID: abc123");
    expect(alert!.body).not.toContain("#S3#");
    expect(frames).toContainEqual(expect.objectContaining({ kind: "alerts.changed", unread: 1 }));
    expect(queued).toHaveLength(1);
    expect(queued[0]!.deliveryId).toBe("maxbounty-abc123");
    expect(queued[0]!.prompt).toContain("Event: maxbounty.conversion");
    expect(queued[0]!.prompt).toContain("adset9");
    expect(queued[0]!.prompt).not.toContain(secret);
  });

  it("reads a form POST, with the secret as a bearer header", async () => {
    const response = await fetch(`${ingress.baseUrl}/hooks/${endpointId}/maxbounty`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/x-www-form-urlencoded" },
      body: "offer_id=77&payout=3&conversion_id=c-9&sub1=tt",
    });
    expect(response.status).toBe(200);
    expect(alerts.store.list()[0]).toMatchObject({ title: "MaxBounty conversion: offer 77 $3.00" });
    expect(alerts.store.list()[0]!.body).toContain("Sub IDs: s1=tt");
  });

  it("reads a JSON POST and lets body fields win over the query", async () => {
    const response = await fetch(postbackUrl("offid=1"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ offid: 2, rate: "0.75", txid: "j-1" }),
    });
    expect(response.status).toBe(200);
    expect(alerts.store.list()[0]!.title).toBe("MaxBounty conversion: offer 2 $0.75");
  });

  it("refuses other methods once authenticated", async () => {
    expect((await fetch(postbackUrl("offid=1"), { method: "PUT" })).status).toBe(405);
  });

  it("dedupes a retried conversion id, across a restart of the door", async () => {
    expect((await (await fetch(postbackUrl("offid=1&rate=5&txid=dup"))).json())).toMatchObject({ duplicate: false });
    expect((await (await fetch(postbackUrl("offid=1&rate=5&txid=dup"))).json())).toMatchObject({ duplicate: true });
    await new Promise<void>((resolve) => ingress.server.close(() => resolve()));
    ingress = await listenWebhookIngress(manager, { port: 0, door: createMaxBountyDoor({ webhooks: manager, dataDir: dir, alert: (input) => { alerts.receive(input); return {}; } }) });
    expect((await (await fetch(postbackUrl("offid=1&rate=5&txid=dup"))).json())).toMatchObject({ duplicate: true });
    expect(alerts.store.list()).toHaveLength(1);
    expect(queued).toHaveLength(1);
    expect(readFileSync(join(dir, MAXBOUNTY_POSTBACKS_FILE), "utf8")).not.toContain(secret);
  });

  it("still records the alert when the webhook is paused", async () => {
    manager.update(webhookId, { enabled: false });
    const response = await fetch(postbackUrl("offid=9&rate=1&txid=p1"));
    expect(await response.json()).toMatchObject({ ok: true, bot: "This webhook is paused" });
    expect(alerts.store.list()).toHaveLength(1);
    expect(queued).toHaveLength(0);
  });
});

describe("MaxBounty postback parsing", () => {
  it("formats payouts", () => {
    expect(formatPayout("12.5")).toBe("$12.50");
    expect(formatPayout("$1,234.5")).toBe("$1234.50");
    expect(formatPayout("0")).toBe("$0.00");
    expect(formatPayout("n/a")).toBe("n/a");
    expect(formatPayout(undefined)).toBeUndefined();
  });

  it("drops unreplaced macros and secret-like params, and titles a conversion without an offer", () => {
    const conversion = parseConversion({ OFFID: "#OFFID#", rate: "#RATE#", key: "whsec_x", campaign: "spring" });
    expect(conversion).toEqual({ subIds: {}, extra: { campaign: "spring" } });
    expect(conversionAlert(conversion).title).toBe("MaxBounty conversion: offer unknown");
  });

  it("caps the remembered conversion ids", () => {
    const file = join(dir, "ledger.json");
    const ledger = openPostbackLedger(file, 3);
    for (let n = 0; n <= 3; n += 1) ledger.add(`e:${n}`);
    expect(ledger.has("e:0")).toBe(false);
    expect(ledger.has("e:1")).toBe(true);
    expect(openPostbackLedger(file, 3).has("e:3")).toBe(true);
    expect(openPostbackLedger(file, 3).has("e:0")).toBe(false);
    expect(MAX_REMEMBERED_POSTBACKS).toBeGreaterThanOrEqual(1_000);
  });

  it("is discoverable through the webhook address", () => {
    const address = webhookAddress(manager, webhookId, "https://bots.example.com");
    expect(address).toMatchObject({ maxbountyUrl: maxBountyPostbackUrl(`https://bots.example.com/hooks/${endpointId}`, secret) });
    expect(maxBountyPostbackUrl("https://x.test/hooks/wh_a", "whsec_b")).toBe("https://x.test/hooks/wh_a/maxbounty/whsec_b?offid=#OFFID#&rate=#RATE#&txid=#CONVERSION_ID#&s1=#S1#&s2=#S2#&s3=#S3#&s4=#S4#&s5=#S5#");
  });
});
