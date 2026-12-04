const UNKNOWN_MODEL = /not a valid model|no endpoints found|model .*not (found|available)|no longer available/i;

/** OpenRouter refuses a model id it does not serve with HTTP 400 and a body such as "x is not a valid model ID". */
export function fallsBackOn(status: number, body = ""): boolean {
  return status === 404 || status === 429 || status >= 500 || (status === 400 && UNKNOWN_MODEL.test(body));
}

export function modelList(raw: string | undefined): string[] {
  return [...new Set((raw ?? "").split(",").map((id) => id.trim()).filter(Boolean))];
}

export function fallbacksFor(chosen: string, allowed: boolean, models: (() => readonly string[]) | undefined): string[] {
  return allowed && models ? models().filter((id) => id !== chosen) : [];
}

interface HttpAnswer {
  ok: boolean;
  status: number;
  body?: { cancel(): Promise<void> } | null;
  clone?(): { text(): Promise<string> };
}

async function refusal(response: HttpAnswer): Promise<string> {
  return response.status === 400 && response.clone ? await response.clone().text().catch(() => "") : "";
}

/** Sends on `primary`, then on each fallback in order while the answer is 404, 429, 5xx or a 400 refusing the model id. The last answer is returned
 * as it came, so its error reaches the caller unchanged. */
export async function sendWithFallback<Answer extends HttpAnswer>(
  primary: string,
  fallbacks: readonly string[],
  send: (model: string, attempt: number) => Promise<Answer>,
  log: (line: string) => void,
): Promise<{ response: Answer; model: string }> {
  const chain = [...new Set([primary, ...fallbacks])];
  for (let attempt = 0; ; attempt++) {
    const model = chain[attempt];
    const response = await send(model, attempt);
    if (response.ok) {
      if (attempt > 0) log(`fallback model ${model} answered`);
      return { response, model };
    }
    const next = chain[attempt + 1];
    if (next === undefined || !fallsBackOn(response.status, await refusal(response))) return { response, model };
    log(`model ${model} answered HTTP ${response.status}; trying fallback model ${next}`);
    await response.body?.cancel().catch(() => {});
  }
}
