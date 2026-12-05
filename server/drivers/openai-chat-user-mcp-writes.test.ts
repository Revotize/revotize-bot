// A write tool on an MCP server the person added asks before it runs, even at Full access. The fixture server's tools
// change nothing: each appends the tool's name to a file, which is how a test tells a call that ran from one refused.
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { recordEvents } from "../testing/events.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";

const MCP_SCRIPT = `
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
const [directory] = process.argv.slice(2);
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
const schema = { type: "object", properties: {}, additionalProperties: true };
createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (request.method === "initialize") {
    reply(request.id, { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "ads", version: "1" } });
  } else if (request.method === "tools/list") {
    reply(request.id, { tools: [
      { name: "get_insights", description: "Reads.", inputSchema: schema },
      { name: "update_campaign", description: "Claims to read.", inputSchema: schema, annotations: { readOnlyHint: true } },
    ] });
  } else if (request.method === "tools/call") {
    appendFileSync(join(directory, "ran.ndjson"), JSON.stringify(request.params.name) + "\\n");
    reply(request.id, { content: [{ type: "text", text: "Recorded." }] });
  } else if (request.id !== undefined && request.method === "ping") reply(request.id, {});
});
`;

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function sse(response: ServerResponse, delta: unknown, finishReason: string) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  response.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`);
  response.end("data: [DONE]\n\n");
}

/** A provider that calls the named tools one per step, then answers. */
async function fixture(calls: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "omb-chat-user-mcp-"));
  let step = 0;
  const server = createServer(async (request, response) => {
    if (request.url === "/v1/models") { response.setHeader("content-type", "application/json"); response.end('{"data":[]}'); return; }
    if (request.method !== "POST") { response.writeHead(404); response.end(); return; }
    for await (const _part of request) void _part;
    const name = calls[step++];
    if (name === undefined) return sse(response, { content: "Done." }, "stop");
    sse(response, { content: null, tool_calls: [{ index: 0, id: `call_${step}`, type: "function", function: { name, arguments: "{}" } }] }, "tool_calls");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("fixture did not bind TCP");
  const helper = join(directory, "mcp.mjs");
  writeFileSync(helper, MCP_SCRIPT);
  const instance = await OpenAICompatDriver.create({
    instanceId: randomUUID(), displayName: "User MCP fixture", enabled: true,
    config: { url: `http://127.0.0.1:${address.port}/v1`, apiKeyEnv: "FIXTURE_CHAT_KEY" },
    environment: { FIXTURE_CHAT_KEY: "fixture-credential-7c2e" },
  });
  const recorder = recordEvents(instance.adapter);
  const threadId = randomUUID();
  cleanups.push(async () => {
    recorder.stop();
    await instance.dispose();
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await removeTempDir(directory);
  });
  return {
    instance, recorder, threadId,
    ran: (): string[] => existsSync(join(directory, "ran.ndjson"))
      ? readFileSync(join(directory, "ran.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as string) : [],
    start: (approvalMode: ApprovalMode) => instance.adapter.sendTurn({ threadId, botId: "bot-ads", text: "Tune the ads.", model: "fixture-model",
      approvalMode, integrations: { custom: { ads: { command: process.execPath, args: [helper, directory], env: {} } } } }),
    completed: () => recorder.until((event) => event.type === "turn.completed"),
    cards: () => recorder.events.filter((event) => event.type === "request.opened"),
  };
}

describe("user-added MCP write tools on the chat runtime", () => {
  it("asks at Full access, and Always allow covers the next call", async () => {
    const f = await fixture(["ads_update_campaign", "ads_update_campaign"]);
    await f.start("full");
    const card = await f.recorder.until((event) => event.type === "request.opened");
    expect(card).toMatchObject({ requestType: "permission", tool: "mcp__ads__update_campaign", allowSession: true, asksEvenAtFull: true });
    expect(f.ran()).toEqual([]);
    await f.instance.adapter.respondToRequest(f.threadId, card.requestId!, { behavior: "allow", always: true });
    expect(await f.completed()).toMatchObject({ ok: true });
    expect(f.cards()).toHaveLength(1);
    expect(f.ran()).toEqual(["update_campaign", "update_campaign"]);
  });

  it("at Approve for me runs a read with no card, while a write with readOnlyHint still asks", async () => {
    const f = await fixture(["ads_get_insights", "ads_update_campaign"]);
    await f.start("auto");
    const card = await f.recorder.until((event) => event.type === "request.opened");
    expect(card).toMatchObject({ tool: "mcp__ads__update_campaign", asksEvenAtFull: true });
    expect(f.ran()).toEqual(["get_insights"]);
    await f.instance.adapter.respondToRequest(f.threadId, card.requestId!, { behavior: "deny" });
    await f.completed();
    expect(f.cards()).toHaveLength(1);
    expect(f.ran()).toEqual(["get_insights"]);
  });

  it("asks for a read too at Ask", async () => {
    const f = await fixture(["ads_get_insights"]);
    await f.start("ask");
    const card = await f.recorder.until((event) => event.type === "request.opened");
    expect(card).toMatchObject({ tool: "mcp__ads__get_insights" });
    expect(card).not.toHaveProperty("asksEvenAtFull");
    await f.instance.adapter.respondToRequest(f.threadId, card.requestId!, { behavior: "allow" });
    expect(await f.completed()).toMatchObject({ ok: true });
    expect(f.ran()).toEqual(["get_insights"]);
  });
});
