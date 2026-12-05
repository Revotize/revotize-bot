import { isOutboundTool } from "../../shared/outbound.ts";

/** How a tool on an MCP server the person added is treated by the chat runtime's gate: a write asks even at Full access
 * unless it is kept allowed, a read runs at Approve for me and above, and unknown keeps the level's usual behaviour. */
export type UserMcpToolClass = "read" | "write" | "unknown";

/** Known writes of servers people add for ad, database and code work (Meta Ads, Supabase, GitHub, Google Ads), named
 * here because a name or hint alone would miss them: running SQL or a notebook can change anything. */
const KNOWN_WRITES: ReadonlySet<string> = new Set([
  "create_campaign", "update_campaign", "create_adset", "update_adset", "create_ad", "update_ad",
  "create_ad_creative", "update_ad_creative", "upload_ad_image", "pause_campaign", "resume_campaign",
  "pause_adset", "resume_adset", "pause_ad", "resume_ad", "update_budget", "set_budget",
  "update_campaign_budget", "update_adset_budget", "set_daily_budget", "set_lifetime_budget", "set_bid",
  "execute_sql", "apply_migration", "deploy_edge_function", "create_project", "pause_project", "restore_project",
  "create_branch", "merge_branch", "reset_branch", "delete_branch", "rebase_branch", "run_query", "query_logs", "run_notebook",
  "create_or_update_file", "push_files", "merge_pull_request", "delete_file", "create_repository", "fork_repository",
  "create_issue", "update_issue", "add_issue_comment", "create_pull_request", "update_pull_request",
  "create_pull_request_review", "update_pull_request_branch",
  "mutate", "mutate_campaigns", "mutate_ad_groups", "mutate_ads", "mutate_budgets", "mutate_keywords",
]);

const WRITE_WORDS: ReadonlySet<string> = new Set([
  "create", "update", "delete", "remove", "pause", "resume", "enable", "disable", "publish", "send", "upload",
  "execute", "apply", "merge", "deploy", "mutate", "push",
]);

/** Words that change something unless the name reads them: get_post and get_adset_budget read, set_daily_budget writes. */
const AMBIGUOUS_VERBS: ReadonlySet<string> = new Set(["post", "set"]);

/** Nouns that point at a change only beside another word (change_campaign_status); alone, a tool named status reports it. */
const AMBIGUOUS_NOUNS: ReadonlySet<string> = new Set(["budget", "bid", "status"]);

function ambiguousWrite(parts: readonly string[]): boolean {
  return parts.some((word) => AMBIGUOUS_VERBS.has(word))
    || (parts.some((word) => AMBIGUOUS_NOUNS.has(word)) && parts.some((word) => !AMBIGUOUS_NOUNS.has(word)));
}

const READ_PREFIXES: ReadonlySet<string> = new Set(["get", "list", "search", "read", "describe", "fetch"]);

function words(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** `annotations` is the tool's MCP `annotations` as listed; `server` names the server for the outbound check. */
export function classifyUserMcpTool(name: string, annotations?: unknown, server = "custom"): UserMcpToolClass {
  const hints = typeof annotations === "object" && annotations !== null ? annotations as Record<string, unknown> : {};
  const parts = words(name);
  if (KNOWN_WRITES.has(parts.join("_")) || hints.destructiveHint === true) return "write";
  if (parts.some((word) => WRITE_WORDS.has(word))) return "write";
  const reads = parts.length > 0 && READ_PREFIXES.has(parts[0]!);
  if (!reads && ambiguousWrite(parts)) return "write";
  if (isOutboundTool(`mcp__${server}__${name}`)) return "write";
  return hints.readOnlyHint === true || reads ? "read" : "unknown";
}
