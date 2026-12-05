import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyThemeColor, FIRST_PAINT_THEME_COLOR, type ThemeColorDocument } from "./browser-chrome";

function meta() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => { attrs.set(name, value); },
  };
}

function doc(...existing: ReturnType<typeof meta>[]): ThemeColorDocument & { created: ReturnType<typeof meta>[] } {
  const created: ReturnType<typeof meta>[] = [];
  return {
    created,
    head: {
      querySelectorAll: () => existing,
      appendChild: (node) => { created.push(node as ReturnType<typeof meta>); },
    },
    createElement: () => meta(),
  };
}

describe("theme-color follows the skin ground", () => {
  it("creates the meta with a dark app ground", () => {
    const page = doc();
    expect(applyThemeColor("#121212", page)).toBe(true);
    expect(page.created).toHaveLength(1);
    expect(page.created[0].getAttribute("name")).toBe("theme-color");
    expect(page.created[0].getAttribute("content")).toBe("#121212");
  });

  it("replaces an existing light bar color when the skin is dark", () => {
    const bar = meta();
    bar.setAttribute("name", "theme-color");
    bar.setAttribute("content", "#fcfcfc");
    const page = doc(bar);
    expect(applyThemeColor("  #0b0c0b  ", page)).toBe(true);
    expect(page.created).toHaveLength(0);
    expect(bar.getAttribute("content")).toBe("#0b0c0b");
  });

  it("accepts a three-digit or six-digit hex color and refuses nine digits", () => {
    const short = doc();
    expect(applyThemeColor("#abc", short)).toBe(true);
    expect(short.created[0].getAttribute("content")).toBe("#abc");
    const full = doc();
    expect(applyThemeColor("#121212", full)).toBe(true);
    const nine = doc();
    expect(applyThemeColor("#123456789", nine)).toBe(false);
    expect(nine.created).toHaveLength(0);
  });

  it("leaves the bar alone when the surface is not a hex color", () => {
    const page = doc();
    expect(applyThemeColor("var(--color-app)", page)).toBe(false);
    expect(applyThemeColor("", page)).toBe(false);
    expect(page.created).toHaveLength(0);
  });

  it("writes the worn surface onto both the light and the dark scheme's meta", () => {
    const light = meta(), dark = meta();
    light.setAttribute("media", "(prefers-color-scheme: light)");
    dark.setAttribute("media", "(prefers-color-scheme: dark)");
    const page = doc(light, dark);
    expect(applyThemeColor("#fcfcfc", page)).toBe(true);
    expect(page.created).toHaveLength(0);
    expect([light.getAttribute("content"), dark.getAttribute("content")]).toEqual(["#fcfcfc", "#fcfcfc"]);
  });
});

describe("first paint's theme-color", () => {
  it("is the palette's light and dark ground per system scheme, and the manifest's is the dark one beside its background", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: light)" content="${FIRST_PAINT_THEME_COLOR.light}" />`);
    expect(html).toContain(`<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${FIRST_PAINT_THEME_COLOR.dark}" />`);
    expect(html.match(/name="theme-color"/g)).toHaveLength(2);
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as { theme_color: string; background_color: string };
    expect(manifest.theme_color).toBe(FIRST_PAINT_THEME_COLOR.dark);
    expect(manifest.background_color).toBe(manifest.theme_color);
    const css = readFileSync("src/styles.css", "utf8");
    const ground = (skin: string) => new RegExp(`\\[data-skin="${skin}"\\] \\{[^}]*?--color-app: (#[0-9a-f]+);`).exec(css)?.[1];
    expect({ light: ground("daylight"), dark: ground("midnight") }).toEqual(FIRST_PAINT_THEME_COLOR);
  });
});
