/** Where a preset's secret goes in the server entry: an environment variable for a command, or a header (with an
 * optional prefix such as `Bearer `) for a server reached by URL. Values stay in config.json the same way a
 * hand-added server's env and header values do, and listings show only their names. */
export type McpPresetSecretPlace = { env: string } | { header: string; prefix?: string };

export interface McpPresetSecret {
  /** Field name the install request uses in `secrets`. */
  name: string;
  label: string;
  /** Where to get it. */
  help?: string;
  optional?: boolean;
  place: McpPresetSecretPlace;
}

interface McpPresetBase {
  id: string;
  name: string;
  description: string;
  docs: string;
  /** False when the address, package or auth was not confirmed against the vendor's current docs. */
  verified: boolean;
  /** Needs a step outside this form (a credentials file, a CLI sign-in) before it works. */
  manualSetup?: string;
  /** The server signs in with OAuth from the server row instead of a pasted key. */
  signIn?: boolean;
  secrets: readonly McpPresetSecret[];
}

export interface RemoteMcpPreset extends McpPresetBase {
  transport: "http";
  url: string;
}

export interface StdioMcpPreset extends McpPresetBase {
  transport: "stdio";
  command: string;
  args: readonly string[];
}

export type McpPreset = RemoteMcpPreset | StdioMcpPreset;

export const MCP_PRESETS: readonly McpPreset[] = [
  {
    id: "supabase",
    name: "Supabase",
    description: "Tables, SQL, migrations, edge functions and logs for your Supabase projects.",
    transport: "http",
    url: "https://mcp.supabase.com/mcp",
    docs: "https://supabase.com/docs/guides/getting-started/mcp",
    verified: true,
    secrets: [{
      name: "SUPABASE_ACCESS_TOKEN", label: "Personal access token",
      help: "supabase.com/dashboard/account/tokens", place: { header: "Authorization", prefix: "Bearer " },
    }],
  },
  {
    id: "github",
    name: "GitHub",
    description: "Repositories, issues, pull requests and Actions through GitHub's hosted MCP server.",
    transport: "http",
    url: "https://api.githubcopilot.com/mcp/",
    docs: "https://github.com/github/github-mcp-server",
    verified: true,
    secrets: [{
      name: "GITHUB_PAT", label: "Personal access token",
      help: "github.com/settings/personal-access-tokens", place: { header: "Authorization", prefix: "Bearer " },
    }],
  },
  {
    id: "meta-ads",
    name: "Meta Ads (Pipeboard)",
    description: "Facebook and Instagram ad accounts, campaigns and insights through Pipeboard's hosted server.",
    transport: "http",
    url: "https://meta-ads.mcp.pipeboard.co/",
    docs: "https://github.com/pipeboard-co/meta-ads-mcp",
    verified: false,
    signIn: true,
    secrets: [],
  },
  {
    id: "google-ads",
    name: "Google Ads",
    description: "Read-only Google Ads reporting with Google's own MCP server.",
    transport: "stdio",
    command: "pipx",
    args: ["run", "--spec", "git+https://github.com/googleads/google-ads-mcp.git", "google-ads-mcp"],
    docs: "https://github.com/googleads/google-ads-mcp",
    verified: false,
    manualSetup: "Needs pipx and Google Application Default Credentials with the adwords scope on this computer.",
    secrets: [
      { name: "GOOGLE_PROJECT_ID", label: "Google Cloud project ID", place: { env: "GOOGLE_PROJECT_ID" } },
      { name: "GOOGLE_ADS_DEVELOPER_TOKEN", label: "Developer token", optional: true, place: { env: "GOOGLE_ADS_DEVELOPER_TOKEN" } },
    ],
  },
  {
    id: "brave-search",
    name: "Brave Search",
    description: "Web, news, image and local search with the Brave Search API.",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@brave/brave-search-mcp-server"],
    docs: "https://github.com/brave/brave-search-mcp-server",
    verified: true,
    secrets: [{ name: "BRAVE_API_KEY", label: "API key", help: "api-dashboard.search.brave.com", place: { env: "BRAVE_API_KEY" } }],
  },
  {
    id: "tavily",
    name: "Tavily",
    description: "Search, extract and crawl the web with Tavily.",
    transport: "http",
    url: "https://mcp.tavily.com/mcp/",
    docs: "https://github.com/tavily-ai/tavily-mcp",
    verified: true,
    secrets: [{ name: "TAVILY_API_KEY", label: "API key", help: "app.tavily.com", place: { header: "Authorization", prefix: "Bearer " } }],
  },
];

export function mcpPreset(id: string): McpPreset | undefined {
  return MCP_PRESETS.find((preset) => preset.id === id);
}

export type McpPresetEntry =
  | { command: string; args: string[]; env: Record<string, string>; enabled: false }
  | { type: "http"; url: string; headers: Record<string, string>; enabled: false };

/** The config.json entry for `preset` with `secrets` placed, saved off; or the missing required secret's name. */
export function mcpPresetEntry(preset: McpPreset, secrets: Readonly<Record<string, unknown>>): { ok: true; entry: McpPresetEntry } | { ok: false; missing: string } {
  const env: Record<string, string> = {};
  const headers: Record<string, string> = {};
  for (const secret of preset.secrets) {
    const raw = secrets[secret.name];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) {
      if (secret.optional) continue;
      return { ok: false, missing: secret.name };
    }
    if ("env" in secret.place) env[secret.place.env] = value;
    else headers[secret.place.header] = `${secret.place.prefix ?? ""}${value}`;
  }
  return preset.transport === "stdio"
    ? { ok: true, entry: { command: preset.command, args: [...preset.args], env, enabled: false } }
    : { ok: true, entry: { type: "http", url: preset.url, headers, enabled: false } };
}
