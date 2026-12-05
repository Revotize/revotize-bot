import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const WEB_SEARCH_TOOL = "web_search";
export const WEB_SEARCH_QUERY_MAX = 400;
export const WEB_SEARCH_RESULTS_MAX = 10;
export const WEB_SEARCH_RESULTS_DEFAULT = 5;

export async function callWebSearchTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/web/search", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: JSON.stringify(body) } : { text: String(body.error ?? "Web search failed. Try again shortly."), isError: true };
}

export const WEB_SEARCH_TOOL_DEFINITION = {
  name: WEB_SEARCH_TOOL,
  description:
    "Search the web and get a short answer with its sources. Read-only. Returns {answer, results:[{title, url, snippet}]}. Use it for any current or factual question you are not sure of, news, prices, docs and anything past your training; cite the urls you rely on. Write one focused query; open a result in the browser only when the snippet is not enough.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      query: { type: "string", minLength: 1, maxLength: WEB_SEARCH_QUERY_MAX, description: "What to search for." },
      max_results: { type: "integer", minimum: 1, maximum: WEB_SEARCH_RESULTS_MAX, description: `How many results, 1-${WEB_SEARCH_RESULTS_MAX}. Default ${WEB_SEARCH_RESULTS_DEFAULT}.` },
    },
    required: ["query"],
  },
};
