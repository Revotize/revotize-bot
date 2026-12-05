import { describe, expect, it } from "vitest";

import { classifyUserMcpTool } from "./user-mcp-tool-class.ts";

describe("classifyUserMcpTool", () => {
  it.each([
    "create_campaign", "update_campaign", "create_adset", "update_adset", "create_ad", "update_ad", "create_ad_creative",
    "update_ad_creative", "upload_ad_image", "pause_campaign", "resume_adset", "set_daily_budget", "update_adset_budget", "set_bid",
    "execute_sql", "apply_migration", "deploy_edge_function", "create_project", "pause_project", "restore_project",
    "create_branch", "merge_branch", "reset_branch", "delete_branch", "run_query", "query_logs", "run_notebook",
    "create_or_update_file", "push_files", "merge_pull_request", "delete_file", "create_issue", "add_issue_comment",
    "mutate", "mutate_campaigns", "removeKeyword", "enable_ad", "disable_ad", "publish_page", "send_message",
    "create_post", "change_campaign_status", "post_comment",
  ])("%s writes", (name) => {
    expect(classifyUserMcpTool(name)).toBe("write");
  });

  it.each([
    "get_post", "get_adset_budget", "list_campaigns", "get_campaign_status", "search_ads", "read_file", "describe_table",
    "fetch_insights", "list_projects", "get_insights", "list_tables", "list_branches", "search_docs", "get_bid_estimate",
  ])("%s reads", (name) => {
    expect(classifyUserMcpTool(name)).toBe("read");
  });

  it("a readOnlyHint makes an unknown name a read", () => {
    expect(classifyUserMcpTool("insights", { readOnlyHint: true })).toBe("read");
    expect(classifyUserMcpTool("insights")).toBe("unknown");
  });

  it("a readOnlyHint on a write name is ignored", () => {
    expect(classifyUserMcpTool("update_campaign", { readOnlyHint: true })).toBe("write");
    expect(classifyUserMcpTool("execute_sql", { readOnlyHint: true })).toBe("write");
    expect(classifyUserMcpTool("set_daily_budget", { readOnlyHint: true })).toBe("write");
  });

  it("a destructiveHint makes any name a write", () => {
    expect(classifyUserMcpTool("insights", { destructiveHint: true })).toBe("write");
    expect(classifyUserMcpTool("get_thing", { destructiveHint: true, readOnlyHint: true })).toBe("write");
  });

  it("plain write, exec and run alone are not writes", () => {
    expect(classifyUserMcpTool("write")).toBe("unknown");
    expect(classifyUserMcpTool("exec")).toBe("unknown");
    expect(classifyUserMcpTool("run")).toBe("unknown");
    expect(classifyUserMcpTool("echo")).toBe("unknown");
  });

  it("a bare status, budget or bid names a lookup, not a change", () => {
    expect(classifyUserMcpTool("status")).toBe("unknown");
    expect(classifyUserMcpTool("budget")).toBe("unknown");
  });

  it("a verb inside a longer word does not count", () => {
    expect(classifyUserMcpTool("list_deployments")).toBe("read");
    expect(classifyUserMcpTool("campaign_updates")).toBe("unknown");
  });

  it("the outbound check still counts", () => {
    expect(classifyUserMcpTool("reply_to_thread")).toBe("write");
  });
});
