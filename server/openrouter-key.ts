type Keyed = { key?: string };

export interface OpenRouterKeySources {
  openrouter?: Keyed;
  openaiCompat?: Keyed & { url?: string };
}

const OPENAI_COMPAT_DEFAULT_URL = "https://openrouter.ai/api/v1";

function isOpenRouterHost(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "openrouter.ai" || host.endsWith(".openrouter.ai");
  } catch {
    return false;
  }
}

/** The OpenRouter key: the saved connection's, else `OPENROUTER_API_KEY`, else the openai-compat key when that instance talks to
 * openrouter.ai (its URL unset means openrouter.ai, as in the driver). */
export function openRouterKey(cfg: OpenRouterKeySources, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const saved = cfg.openrouter?.key?.trim() || env.OPENROUTER_API_KEY?.trim();
  if (saved) return saved;
  const compatKey = cfg.openaiCompat?.key?.trim() || env.OPENAI_COMPAT_API_KEY?.trim();
  const compatUrl = cfg.openaiCompat?.url?.trim() || env.OPENAI_COMPAT_URL?.trim() || OPENAI_COMPAT_DEFAULT_URL;
  return compatKey && isOpenRouterHost(compatUrl) ? compatKey : undefined;
}
