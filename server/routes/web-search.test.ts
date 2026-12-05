import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import { availableTools } from "../drivers/agents-catalog.ts";
import { catalogProfileFromEnv } from "../drivers/agents-catalog-profile.ts";
import { agentsServerEnv, type AgentsConversation } from "../agents-turn.ts";
import { PASS } from "./table.ts";
import { createWebSearchRoute, readWebSearchCompletion, webSearchReady } from "./web-search.ts";

const KEY = "sk-or-v1-fakekey";

const COMPLETION = {
  choices: [{
    message: {
      content: "  Node 24 is the current LTS. ",
      annotations: [
        { type: "url_citation", url_citation: { url: "https://nodejs.org/en/about/releases", title: "Releases", content: "Node.js 24\n is  LTS", start_index: 0, end_index: 5 } },
        { type: "url_citation", url_citation: { url: "https://nodejs.org/en/about/releases", title: "Duplicate" } },
        { type: "file", file: {} },
        { type: "url_citation", url_citation: { url: "https://example.test/b" } },
      ],
    },
  }],
};

async function call(body: unknown, options: { key?: string; env?: NodeJS.ProcessEnv; fetchImpl?: typeof fetch; path?: string } = {}) {
  const fetchImpl = vi.fn<typeof fetch>(options.fetchImpl ?? (async () => new Response(JSON.stringify(COMPLETION), { status: 200 })));
  const route = createWebSearchRoute({ key: () => ("key" in options ? options.key : KEY), env: options.env ?? {}, fetchImpl });
  const json = vi.fn();
  const res = Object.assign(new EventEmitter(), { writableEnded: false }) as never;
  const outcome = await route({ method: "POST", path: options.path ?? "/api/internal/web/search", res, json, botId: "bot-1", readBody: async () => body, folders: async () => ({ roots: [], vmWorkspace: null }) });
  const [, status, payload] = json.mock.calls[0] ?? [];
  return { outcome, status: status as number | undefined, payload: payload as Record<string, unknown> | undefined, fetchImpl };
}

describe("web_search route", () => {
  it("asks OpenRouter's web plugin and maps url_citation annotations", async () => {
    const { status, payload, fetchImpl } = await call({ query: "node lts", max_results: 3 }, { env: { OMB_WEB_SEARCH_MODEL: "openai/gpt-5-nano" } });
    expect(status).toBe(200);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect((init!.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const sent = JSON.parse(String(init!.body));
    expect(sent.model).toBe("openai/gpt-5-nano");
    expect(sent.plugins).toEqual([{ id: "web", max_results: 3 }]);
    expect(sent.messages[0].content).toContain("node lts");
    expect(payload).toEqual({
      answer: "Node 24 is the current LTS.",
      results: [
        { title: "Releases", url: "https://nodejs.org/en/about/releases", snippet: "Node.js 24 is LTS" },
        { title: "https://example.test/b", url: "https://example.test/b", snippet: "" },
      ],
    });
  });

  it("defaults to five results on gpt-4o-mini", async () => {
    const { fetchImpl } = await call({ query: "x" });
    const sent = JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body));
    expect(sent).toMatchObject({ model: "openai/gpt-4o-mini", plugins: [{ id: "web", max_results: 5 }] });
  });

  it("caps results at max_results", () => {
    expect(readWebSearchCompletion(COMPLETION, 1)?.results).toHaveLength(1);
    expect(readWebSearchCompletion({ nope: true }, 5)).toBeNull();
  });

  it("refuses bad input without calling out", async () => {
    for (const body of [{}, { query: "" }, { query: "a".repeat(401) }, { query: "a", max_results: 11 }]) {
      const { status, fetchImpl } = await call(body);
      expect(status).toBe(400);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it("refuses without a key or with the kill switch", async () => {
    for (const options of [{ key: undefined }, { key: "  " }, { env: { OMB_WEB_SEARCH: "0" } }]) {
      const { status, fetchImpl } = await call({ query: "a" }, options);
      expect(status).toBe(409);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it("reports an upstream failure without the key", async () => {
    const failed = await call({ query: "a" }, { fetchImpl: async () => new Response(`bad key ${KEY}`, { status: 401 }) });
    expect(failed.status).toBe(502);
    expect(JSON.stringify(failed.payload)).not.toContain(KEY);
    const thrown = await call({ query: "a" }, { fetchImpl: async () => { throw new Error(`net ${KEY}`); } });
    expect(thrown.status).toBe(502);
    expect(JSON.stringify(thrown.payload)).not.toContain(KEY);
  });

  it("passes other paths on", async () => {
    expect((await call({ query: "a" }, { path: "/api/internal/other" })).outcome).toBe(PASS);
  });
});

describe("web_search gating", () => {
  const base = { skillAuthoring: false, sharedComputers: false, voiceNotes: false, cloudHome: false, chief: false, botId: "b" };
  const names = (webSearch: boolean) => availableTools({ ...base, webSearch }).map((tool) => tool.name);

  it("is listed only when web search is ready", () => {
    expect(names(true)).toContain("web_search");
    expect(names(false)).not.toContain("web_search");
    expect(availableTools(base).map((tool) => tool.name)).not.toContain("web_search");
  });

  it("follows the key and the kill switch from host to profile", () => {
    expect(webSearchReady(KEY, {})).toBe(true);
    expect(webSearchReady(undefined, {})).toBe(false);
    expect(webSearchReady(KEY, { OMB_WEB_SEARCH: "0" })).toBe(false);
    const conversation = (webSearch: boolean): AgentsConversation => ({
      threadId: "t", room: false, teamComputer: false, bot: { id: "b" } as AgentsConversation["bot"],
      host: { skillAuthoring: false, sharedComputers: false, cloudHome: false, team: false, voiceNotes: false, x: false, research: false, imageGeneration: false, localVm: false, webSearch },
    });
    const env = (webSearch: boolean) => agentsServerEnv(conversation(webSearch), { generation: "g", depth: 0, skillAuthoring: false }, () => "bearer", "http://h");
    expect(catalogProfileFromEnv(env(true)).webSearch).toBe(true);
    expect(catalogProfileFromEnv(env(false)).webSearch).toBe(false);
  });
});
