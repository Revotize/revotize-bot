import { z } from "zod";

import { WEB_SEARCH_QUERY_MAX, WEB_SEARCH_RESULTS_DEFAULT, WEB_SEARCH_RESULTS_MAX } from "../drivers/agents-web-search-tool.ts";
import type { HelperToolContext } from "./helper-tools.ts";
import { PASS } from "./table.ts";

const PATH = "/api/internal/web/search";
const OPENROUTER_CHAT = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "openai/gpt-4o-mini";
const TIMEOUT_MS = 45_000;
const SNIPPET_MAX = 500;

export interface WebSearchDeps {
  /** The OpenRouter key from config.json, read per request. */
  key: () => string | undefined;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
}

/** web_search is offered while an OpenRouter key is saved and OMB_WEB_SEARCH is not "0". */
export function webSearchReady(key: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(key?.trim()) && env.OMB_WEB_SEARCH !== "0";
}

const requestSchema = z.object({
  query: z.string().trim().min(1).max(WEB_SEARCH_QUERY_MAX),
  max_results: z.number().int().min(1).max(WEB_SEARCH_RESULTS_MAX).optional(),
});

export interface WebSearchResult { title: string; url: string; snippet: string }

const citationSchema = z.object({
  type: z.literal("url_citation"),
  url_citation: z.object({ url: z.string(), title: z.string().optional(), content: z.string().optional() }),
});

const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish(), annotations: z.array(z.unknown()).nullish() }) })).min(1),
});

/** The answer and its url_citation annotations from an OpenRouter web-plugin completion, one result per url. */
export function readWebSearchCompletion(payload: unknown, limit: number): { answer: string; results: WebSearchResult[] } | null {
  const parsed = completionSchema.safeParse(payload);
  if (!parsed.success) return null;
  const message = parsed.data.choices[0]!.message;
  const results: WebSearchResult[] = [];
  const seen = new Set<string>();
  for (const annotation of message.annotations ?? []) {
    const citation = citationSchema.safeParse(annotation);
    if (!citation.success) continue;
    const { url, title, content } = citation.data.url_citation;
    if (seen.has(url)) continue;
    seen.add(url);
    results.push({ title: title?.trim() || url, url, snippet: (content ?? "").replace(/\s+/g, " ").trim().slice(0, SNIPPET_MAX) });
    if (results.length >= limit) break;
  }
  return { answer: (message.content ?? "").trim(), results };
}

export function createWebSearchRoute(deps: WebSearchDeps) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  return async (ctx: HelperToolContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== PATH) return PASS;
    const key = deps.key()?.trim();
    if (!key || !webSearchReady(key, env)) return void ctx.json(ctx.res, 409, { error: "Web search needs an OpenRouter key in Settings, and it is not on here." });
    const parsed = requestSchema.safeParse(await ctx.readBody());
    if (!parsed.success) return void ctx.json(ctx.res, 400, { error: `web_search takes a query of 1-${WEB_SEARCH_QUERY_MAX} characters and max_results of 1-${WEB_SEARCH_RESULTS_MAX}.` });
    const maxResults = parsed.data.max_results ?? WEB_SEARCH_RESULTS_DEFAULT;
    const call = new AbortController();
    const timer = setTimeout(() => call.abort(), TIMEOUT_MS);
    ctx.res.once("close", () => { if (!ctx.res.writableEnded) call.abort(); });
    try {
      const response = await fetchImpl(OPENROUTER_CHAT, {
        method: "POST",
        signal: call.signal,
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: env.OMB_WEB_SEARCH_MODEL?.trim() || DEFAULT_MODEL,
          plugins: [{ id: "web", max_results: maxResults }],
          messages: [{ role: "user", content: `Search the web and answer briefly, citing sources: ${parsed.data.query}` }],
        }),
      });
      if (!response.ok) return void ctx.json(ctx.res, 502, { error: `Web search failed: OpenRouter answered ${response.status}. Try again shortly.` });
      const read = readWebSearchCompletion(await response.json().catch(() => null), maxResults);
      if (!read) return void ctx.json(ctx.res, 502, { error: "Web search failed: OpenRouter sent an answer that could not be read." });
      ctx.json(ctx.res, 200, read);
    } catch {
      ctx.json(ctx.res, 502, { error: call.signal.aborted ? "Web search took too long and was stopped." : "Web search could not reach OpenRouter. Try again shortly." });
    } finally {
      clearTimeout(timer);
    }
  };
}
