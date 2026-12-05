import { fetchPublicPage, type PageFetchOptions } from "./wait-probes.ts";

export const JSON_OPS = ["gt", "gte", "lt", "lte", "eq", "ne", "changed"] as const;
export type JsonOp = (typeof JSON_OPS)[number];
export type JsonPathStep = string | number;
export const JSON_MAX_BYTES = 1024 * 1024;
export const JSON_PATH_MAX = 256;

const OP_WORDS: Record<JsonOp, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=", ne: "≠", changed: "changes" };
export const opWords = (op: JsonOp) => OP_WORDS[op];

/** `data.0.spend`, `data[0].spend`, `rows[2]["cost.usd"]`; an empty path is the whole document. Null when malformed. */
export function parseJsonPath(path: string): JsonPathStep[] | null {
  const steps: JsonPathStep[] = [];
  let at = 0;
  const source = path.trim();
  if (source.length > JSON_PATH_MAX) return null;
  while (at < source.length) {
    if (source[at] === "[") {
      const quoted = /^\[\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*\]/.exec(source.slice(at));
      const index = /^\[\s*(\d+)\s*\]/.exec(source.slice(at));
      if (quoted) steps.push((quoted[1] ?? quoted[2]!).replace(/\\(.)/g, "$1"));
      else if (index) steps.push(Number(index[1]));
      else return null;
      at += (quoted ?? index)![0].length;
    } else {
      const word = /^[^.[\]]+/.exec(source.slice(at));
      if (!word) return null;
      steps.push(/^\d+$/.test(word[0]) ? Number(word[0]) : word[0]);
      at += word[0].length;
    }
    if (at < source.length) {
      if (source[at] === ".") {
        at += 1;
        if (at >= source.length || source[at] === ".") return null;
      } else if (source[at] !== "[") return null;
    }
  }
  return steps;
}

export function readJsonPath(document: unknown, steps: readonly JsonPathStep[]): { found: true; value: unknown } | { found: false } {
  let here = document;
  for (const step of steps) {
    if (Array.isArray(here) && typeof step === "number" && step < here.length) here = here[step];
    else if (here !== null && typeof here === "object" && !Array.isArray(here) && Object.hasOwn(here, String(step))) here = (here as Record<string, unknown>)[String(step)];
    else return { found: false };
  }
  return { found: true, value: here };
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/** A number, or a numeric string, compares as a number; anything else compares as its JSON text. */
export function compareJsonValue(current: unknown, op: Exclude<JsonOp, "changed">, wanted: number | string): boolean {
  const a = asNumber(current), b = asNumber(wanted);
  if (op === "eq" || op === "ne") {
    const same = a !== null && b !== null ? a === b : (typeof current === "string" ? current : JSON.stringify(current)) === String(wanted);
    return op === "eq" ? same : !same;
  }
  if (a === null || b === null) return false;
  switch (op) {
    case "gt": return a > b;
    case "gte": return a >= b;
    case "lt": return a < b;
    case "lte": return a <= b;
  }
}

export type JsonResult = { ok: true; found: boolean; value: unknown } | { ok: false; refused: boolean; error: string };

export async function fetchJsonValue(rawUrl: string, path: string, options: PageFetchOptions = {}): Promise<JsonResult> {
  const steps = parseJsonPath(path);
  if (!steps) return { ok: false, refused: true, error: "path is not a JSON path like data.0.spend or data[0].spend." };
  const cap = options.maxBytes ?? JSON_MAX_BYTES;
  const page = await fetchPublicPage(rawUrl, { ...options, maxBytes: cap + 1, accept: "application/json" });
  if (!page.ok) return page;
  if (page.body.length > cap) return { ok: false, refused: false, error: `The answer is larger than ${Math.round(cap / 1024)} KB.` };
  let document: unknown;
  try {
    document = JSON.parse(page.body.toString("utf8"));
  } catch {
    return { ok: false, refused: false, error: "The address did not answer with JSON." };
  }
  const read = readJsonPath(document, steps);
  return read.found ? { ok: true, found: true, value: read.value } : { ok: true, found: false, value: undefined };
}
