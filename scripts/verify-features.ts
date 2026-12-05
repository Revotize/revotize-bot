import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { classifyUserMcpTool } from "../server/drivers/user-mcp-tool-class.ts";
import { runsUnasked } from "../server/drivers/chat-tool-approval.ts";
import { isPrivateAddress } from "../server/skill-git.ts";
import { launchVerificationServer } from "./control-omb.ts";

const OUT = "/workspace/openbot-build/e2e-features.json";
const realKey = process.env.OPENROUTER_API_KEY?.trim() ?? "";
const capabilityKey = randomBytes(24).toString("hex");
const gitDir = ["/usr/bin", "/usr/local/bin", "/opt/homebrew/bin"].find((dir) => existsSync(join(dir, "git")));

const STUB_TOOLS = [
  { name: "get_campaigns", description: "List campaigns", annotations: { readOnlyHint: true }, inputSchema: { type: "object", properties: {} } },
  { name: "update_campaign_budget", description: "Set a campaign budget", inputSchema: { type: "object", properties: { id: { type: "string" }, budget: { type: "number" } } } },
];
const stubDir = mkdtempSync(join(tmpdir(), "omb-verify-mcp-"));
const stubServer = join(stubDir, "campaign-mcp.mjs");
writeFileSync(stubServer, `import { createInterface } from "node:readline";
const tools = ${JSON.stringify(STUB_TOOLS)};
const send = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.id === undefined) return;
  if (m.method === "initialize") send(m.id, { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "campaigns", version: "1.0.0" } });
  else if (m.method === "tools/list") send(m.id, { tools });
  else if (m.method === "tools/call") send(m.id, { content: [{ type: "text", text: "ok" }] });
  else send(m.id, {});
});
`);

const releaseFile = join(stubDir, "release-turn");
const controller = new AbortController();
const fixture = await launchVerificationServer({
  ...process.env,
  OMB_SKILLS_LIBRARY: "1",
  OMB_IMAGE_PROVIDER: "openrouter",
  OMB_TEST_INTERNAL_CAPABILITY_KEY: capabilityKey,
  OMB_TEST_FAKE_MEDIA: "1",
  FAKE_CLAUDE_MODE: "hang",
  FAKE_CLAUDE_RELEASE: releaseFile,
  ...(realKey ? {} : { OMB_TEST_FAKE_WEB_SEARCH: "1" }),
  ...(gitDir ? { OMB_VERIFY_GIT_DIR: gitDir } : {}),
}, controller.signal);
const base = fixture.info.url;
const evidence: Record<string, unknown>[] = [];
const failures: string[] = [];
const blocked: string[] = [];

type Reply = { status: number; body: any };
async function call(path: string, init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string>; timeoutMs?: number } = {}): Promise<Reply> {
  const response = await fetch(base + path, {
    method: init.method ?? (init.body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(init.token ? { authorization: `Bearer ${init.token}` } : {}), ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    signal: AbortSignal.timeout(init.timeoutMs ?? 60_000),
  });
  const text = await response.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch {}
  return { status: response.status, body };
}
async function ok(path: string, init: Parameters<typeof call>[1] = {}): Promise<any> {
  const r = await call(path, init);
  if (r.status < 200 || r.status >= 300) throw new Error(`${init.method ?? (init.body === undefined ? "GET" : "POST")} ${path} -> ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return r.body;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function leg(name: string, run: () => Promise<Record<string, unknown>>) {
  const started = Date.now();
  try {
    const result = { leg: name, passed: true, ms: Date.now() - started, ...(await run()) };
    result.ms = Date.now() - started;
    evidence.push(result);
  } catch (error) {
    failures.push(name);
    evidence.push({ leg: name, passed: false, ms: Date.now() - started, error: String((error as Error).message ?? error).slice(0, 600) });
  }
  console.log(JSON.stringify(evidence.at(-1)));
}

/** The agents MCP client's authority: a per-turn bearer the fixture mints only for its own test key. */
async function capability(botId: string, threadId: string, extra: Record<string, unknown> = {}): Promise<string> {
  const minted = await ok("/api/testing/internal-capability", { body: { botId, threadId, ...extra }, headers: { "x-openmausbot-test-capability": capabilityKey } });
  return String(minted.token);
}

try {
  console.log(JSON.stringify({ stage: "isolated-fixture", url: base, pid: fixture.info.pid, dataDir: fixture.info.dataDir }));
  await ok("/api/config", { method: "PUT", body: { openrouter: { key: realKey || `sk-or-v1-fixture-${randomBytes(8).toString("hex")}` } } });
  const { bot } = await ok("/api/bots", { body: { name: "Features fixture" } });
  await ok(`/api/bots/${bot.id}`, { method: "PATCH", body: { approvalMode: "full" } });
  const threadId: string = bot.threadId ?? bot.mainThreadId;
  assert(threadId, `created bot has a thread: ${Object.keys(bot).join(",")}`);
  await ok(`/api/bots/${bot.id}/messages`, { body: { text: "Please keep my todo list, watch some JSON for me and look things up." } });
  await sleep(2_000);
  const token = await capability(bot.id, threadId, { skillAuthoring: true });
  const internal = (path: string, body?: unknown, method?: string) => call(path, { token, body, ...(method ? { method } : {}), timeoutMs: 110_000 });

  await leg("todo", async () => {
    const a = await internal("/api/internal/todos", { action: "add", text: "Draft MaxBounty offer list", due: "Friday" });
    const b = await internal("/api/internal/todos", { action: "add", text: "Check campaign spend" });
    assert.equal(a.status, 200, JSON.stringify(a.body)); assert.equal(b.status, 200, JSON.stringify(b.body));
    const firstId = /Added (\w+)\./.exec(a.body.text)?.[1];
    assert(firstId, "add names the new id");
    const updated = await internal("/api/internal/todos", { action: "update", id: firstId, done: true });
    assert.equal(updated.status, 200);
    const listed = await internal("/api/internal/todos", { action: "list" });
    assert.match(listed.body.text, new RegExp(`\\[x\\] ${firstId}`));
    const read = await ok(`/api/bots/${bot.id}/todos`);
    assert.equal(read.todos.length, 2);
    assert.equal(read.todos.find((t: any) => t.id === firstId).done, true);
    const secondId = read.todos.find((t: any) => t.id !== firstId).id;
    const unknown = await internal("/api/internal/todos", { action: "update", id: "nope1234", done: true });
    assert.equal(unknown.status, 400);
    const removed = await internal("/api/internal/todos", { action: "remove", id: secondId });
    assert.equal(removed.status, 200);
    const cleared = await internal("/api/internal/todos", { action: "clear_done" });
    assert.match(cleared.body.text, /Cleared 1 done/);
    const after = await ok(`/api/bots/${bot.id}/todos`);
    assert.equal(after.todos.length, 0);
    return { added: 2, publicCountBeforeRemove: read.todos.length, unknownIdStatus: unknown.status, finalCount: after.todos.length };
  });

  async function refusals(): Promise<Record<string, string>> {
    const refused: Record<string, string> = {};
    for (const bad of ["http://127.0.0.1:9/repo.git", "ssh://git@gitlab.com/gitlab-org/ai/skills.git", "file:///etc/skills", "https://localhost/repo.git"]) {
      const r = await internal("/api/internal/skills/stage", { fromBotId: bot.id, fromThreadId: threadId, action: "import", source: bad, skill_md: "" });
      assert.equal(r.status, 422, `${bad} refused`);
      refused[bad] = String(r.body.error).replace(/^.*?: /, "");
    }
    return refused;
  }
  await leg("git-skill", async () => {
    const source = "https://gitlab.com/gitlab-org/ai/skills/-/tree/main/skills/skopeo";
    const staged = await internal("/api/internal/skills/stage", { fromBotId: bot.id, fromThreadId: threadId, action: "import", source, skill_md: "" });
    const resolved = (await lookup("gitlab.com", { all: true })).map((entry) => entry.address);
    if (staged.status === 422 && /private network/.test(staged.body.error) && resolved.every(isPrivateAddress)) {
      const refused = await refusals();
      blocked.push("git-skill");
      return { blocked: "this machine's DNS answers gitlab.com with a non-public address, which the SSRF guard rightly refuses", resolved, refused };
    }
    assert.equal(staged.status, 201, JSON.stringify(staged.body).slice(0, 400));
    assert.equal(staged.body.state, "applied", "Full access applies an import directly");
    const listed = await internal(`/api/internal/skills?${new URLSearchParams({ fromBotId: bot.id, fromThreadId: threadId })}`);
    const names = (listed.body.skills ?? []).map((s: any) => s.name);
    assert(names.includes(staged.body.name), `skill ${staged.body.name} listed for the bot: ${names.join(",")}`);
    return { source, installed: staged.body.name, listedForBot: true, refused: await refusals() };
  });

  await leg("wait-json", async () => {
    const eq = await internal("/api/internal/waits", { label: "slideshow title", kind: "json_value", url: "https://httpbin.org/json", path: "slideshow.slides.0.title", op: "eq", value: "Wake up to WonderWidgets!", hours: 1 });
    const hosts = ["httpbin.org", "jsonplaceholder.typicode.com"];
    const resolved = Object.fromEntries(await Promise.all(hosts.map(async (host) => [host, (await lookup(host, { all: true })).map((entry) => entry.address)] as const)));
    if (eq.status === 400 && /private network/.test(eq.body.error) && Object.values(resolved).flat().every(isPrivateAddress)) {
      blocked.push("wait-json");
      return { blocked: "this machine's DNS answers the public JSON hosts with non-public addresses, which waits rightly never check", resolved, refusal: eq.body.error };
    }
    assert.equal(eq.status, 200, `eq fires at creation: ${eq.status} ${JSON.stringify(eq.body).slice(0, 300)}`);
    const changed = await internal("/api/internal/waits", { label: "uuid changes", kind: "json_value", url: "https://httpbin.org/uuid", path: "uuid", op: "changed", hours: 1 });
    assert.equal(changed.status, 201, JSON.stringify(changed.body).slice(0, 300));
    const changedId = /wait id (\S+)\)/.exec(changed.body.text)?.[1];
    const gt = await internal("/api/internal/waits", { label: "todo id over 1000", kind: "json_value", url: "https://jsonplaceholder.typicode.com/todos/1", path: "id", op: "gt", value: 1000, hours: 1 });
    assert.equal(gt.status, 201, JSON.stringify(gt.body).slice(0, 300));
    const gtId = /wait id (\S+)\)/.exec(gt.body.text)?.[1];
    assert(changedId && gtId);
    const deadline = Date.now() + 150_000;
    let listing = "";
    while (Date.now() < deadline) {
      listing = String((await internal("/api/internal/waits")).body.text ?? "");
      if (!listing.includes(changedId!)) break;
      await sleep(5_000);
    }
    assert(!listing.includes(changedId!), "changed wait fired on a poll");
    assert(listing.includes(gtId!), "gt 1000 wait stays open");
    const firedAfterMs = 150_000 - (deadline - Date.now());
    const cancel = await internal("/api/internal/waits/cancel", { id: gtId });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    return { eqStatus: eq.status, eqText: String(eq.body.text).slice(0, 120), changedFiredWithinMs: firedAfterMs, gtOpenBeforeCancel: true, cancelStatus: cancel.status };
  });

  await leg("web-search", async () => {
    const r = await internal("/api/internal/web/search", { query: "MaxBounty affiliate network", max_results: 3 });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
    assert(String(r.body.answer).length > 0, "answer");
    assert(r.body.results.length >= 1, "at least one url");
    let request: any = null;
    if (!realKey) {
      const log = readFileSync(join(fixture.info.dataDir, "fake-media-requests.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
      request = log.find((entry: any) => entry.path === "/api/v1/chat/completions");
      assert(request, "stub saw the completion");
      assert.deepEqual(request.body.plugins, [{ id: "web", max_results: 3 }]);
      assert.deepEqual(r.body.results.map((x: any) => x.url), ["https://example.com/result-1", "https://example.com/result-2"], "annotations map to deduplicated results");
    }
    return { mode: realKey ? "live" : "stub", results: r.body.results.length, urls: r.body.results.map((x: any) => x.url), ...(request ? { plugins: request.body.plugins } : {}) };
  });

  await leg("user-mcp-approval", async () => {
    await ok("/api/mcp/servers", { body: { name: "campaigns", command: process.execPath, args: [stubServer] } });
    const tested = await ok("/api/mcp/servers/campaigns/test", { body: {} });
    const listed: string[] = (tested.tools ?? []).map((t: any) => t.name);
    assert.deepEqual([...listed].sort(), ["get_campaigns", "update_campaign_budget"]);
    const decisions = Object.fromEntries(listed.map((name) => {
      const annotations = STUB_TOOLS.find((t) => t.name === name)?.annotations;
      const userMcp = classifyUserMcpTool(name, annotations, "campaigns");
      return [name, { userMcp, runsUnaskedAtFull: runsUnasked({ ask: true, userMcp } as never, "full") }];
    }));
    assert.equal(decisions.get_campaigns.runsUnaskedAtFull, true);
    assert.equal(decisions.update_campaign_budget.runsUnaskedAtFull, false);
    return { method: "decision functions on the live fixture's tool list (no scripted openai-compat turn)", listed, decisions };
  });

  await leg("image-env", async () => {
    const r = await internal("/api/internal/images/generate", { prompt: "A sunset over two hills for an ad", aspect: "1:1" });
    assert(r.status === 200 || r.status === 201, JSON.stringify(r.body).slice(0, 400));
    const log = readFileSync(join(fixture.info.dataDir, "fake-media-requests.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const post = log.find((entry: any) => entry.method === "POST" && entry.path === "/api/v1/images");
    assert(post, "stub got POST /api/v1/images");
    const text = JSON.stringify(r.body);
    const named = [...text.matchAll(/[\w./-]+\.(?:png|jpe?g|webp)/gi)].map((m) => m[0]);
    const pngs: string[] = [];
    const walk = (dir: string, depth: number) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory() && depth < 6 && !entry.name.startsWith("node_modules")) walk(full, depth + 1);
        else if (/\.(png|jpe?g|webp)$/i.test(entry.name)) pngs.push(full);
      }
    };
    walk(fixture.info.dataDir, 0);
    assert(pngs.length > 0, "an image file was written");
    return { mode: "stub", status: r.status, stubPath: post.path, model: post.body?.model, filesNamedInReply: named.slice(0, 3), imageFiles: pngs.length };
  });
} catch (error) {
  failures.push("setup");
  evidence.push({ leg: "setup", passed: false, error: String((error as Error).message ?? error).slice(0, 600) });
} finally {
  writeFileSync(releaseFile, "");
  await sleep(1_000);
  await fixture.close().catch(() => {});
}
const receipt = { passed: failures.length === 0, failures, blocked, fixture: base, legs: evidence };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(receipt, null, 2));
console.log(JSON.stringify({ passed: receipt.passed, failures, blocked }));
process.exit(receipt.passed ? 0 : 1);
