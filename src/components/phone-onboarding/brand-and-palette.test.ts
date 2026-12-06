import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { luminance } from "@/lib/brand";
import en from "@/locales/en.json";
import ptBr from "@/locales/pt-br.json";

const here = dirname(fileURLToPath(import.meta.url));
const NAMES = /revotize|nexora/i;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

describe("the product name on the phone screens", () => {
  it("comes only from productName(), so renaming the product is one line", () => {
    for (const file of files(here)) {
      if (file.endsWith(".test.ts")) continue;
      expect(readFileSync(file, "utf8"), file).not.toMatch(NAMES);
    }
    const phone = (pack: Record<string, string>) => Object.entries(pack).filter(([key]) => /^phone(Welcome|Setup|Home)\./.test(key));
    for (const [key, value] of [...phone(en), ...phone(ptBr)]) expect(value, key).not.toMatch(NAMES);
  });
});

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("the phone screens' palette", () => {
  const css = readFileSync(join(here, "onboarding.css"), "utf8");
  const token = (name: string) => {
    const value = new RegExp(`--rv-${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
    expect(value, name).toBeDefined();
    return value!;
  };

  it("keeps every text colour at 4.5:1 on the surfaces it sits on", () => {
    for (const surface of ["ground", "sheet"]) {
      for (const text of ["ink", "ink-2", "ink-3", "sig-deep"]) expect(contrast(token(text), token(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token("sig-deep"), token("sig-tint"))).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#fffdf8", token("ink"))).toBeGreaterThanOrEqual(4.5);
  });
});
