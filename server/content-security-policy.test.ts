import { describe, expect, it, vi } from "vitest";

import { BOT_HTML_CDNS, BOT_HTML_CSP, mcpAppCsp } from "../shared/app-frame/csp.ts";
import { APP_SHELL_CSP, FRAMING_ONLY_CSP, appShellCsp } from "./content-security-policy.ts";

function directives(policy: string): Map<string, string[]> {
  return new Map(policy.split(";").map((part) => part.trim().split(/\s+/)).filter(([name]) => name).map(([name, ...sources]) => [name!, sources]));
}

const shell = directives(APP_SHELL_CSP);

describe("APP_SHELL_CSP", () => {
  it("defines the directives that have no default-src fallback, and locks plugins, base and forms", () => {
    expect(shell.get("default-src")).toEqual(["'self'"]);
    expect(shell.get("object-src")).toEqual(["'none'"]);
    expect(shell.get("base-uri")).toEqual(["'self'"]);
    expect(shell.get("form-action")).toEqual(["'self'"]);
    expect(shell.get("frame-ancestors")).toEqual(["'none'"]);
  });

  it("never uses a bare wildcard source or a duplicate directive", () => {
    expect(Object.values(Object.fromEntries(shell)).flat()).not.toContain("*");
    expect(shell.size).toBe(APP_SHELL_CSP.split(";").length);
  });

  it("lets the shell's own workers, blob downloads and previews, voice and live connections through", () => {
    expect(shell.get("worker-src")).toEqual(expect.arrayContaining(["'self'", "blob:"]));
    expect(shell.get("img-src")).toEqual(expect.arrayContaining(["'self'", "data:", "blob:", "https:"]));
    expect(shell.get("media-src")).toEqual(expect.arrayContaining(["'self'", "blob:"]));
    expect(shell.get("connect-src")).toEqual(expect.arrayContaining(["'self'", "https:", "wss:"]));
    expect(shell.get("frame-src")).toEqual(expect.arrayContaining(["'self'", "blob:", "https:"]));
    expect(shell.get("script-src")).toContain("blob:");
  });

  // A srcdoc app frame inherits the shell's policy, so the shell must grant whatever the frame's own policy grants.
  it.each([
    ["bot HTML", BOT_HTML_CSP],
    ["an MCP app with https and loopback domains", mcpAppCsp({ connect: ["https://api.example.com", "wss://live.example.com", "http://127.0.0.1:8123"], resources: ["https://assets.example.com", "http://localhost:3000"] })],
  ])("grants every source %s's frame policy does", (_name, framePolicy) => {
    const allows = (directive: string, source: string) => {
      const list = shell.get(directive) ?? shell.get("default-src")!;
      if (list.includes(source)) return true;
      const scheme = /^([a-z]+):\/\//.exec(source)?.[1];
      if (scheme && list.includes(`${scheme}:`)) return true;
      return /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(source) && list.includes(source.replace(/:\d+$/, ":*"));
    };
    for (const [directive, sources] of directives(framePolicy)) {
      if (!directive.endsWith("-src") || sources.includes("'none'")) continue;
      for (const source of sources) expect(allows(directive, source), `${directive} ${source}`).toBe(true);
    }
    expect(BOT_HTML_CDNS.every((cdn) => allows("script-src", cdn))).toBe(true);
  });
});

describe("appShellCsp", () => {
  it("keeps the default when OMB_CSP is unset or blank", () => {
    expect(appShellCsp({})).toBe(APP_SHELL_CSP);
    expect(appShellCsp({ OMB_CSP: "  " })).toBe(APP_SHELL_CSP);
  });

  it("drops to framing protection alone for OMB_CSP=off", () => {
    expect(appShellCsp({ OMB_CSP: "off" })).toBe(FRAMING_ONLY_CSP);
    expect(appShellCsp({ OMB_CSP: " OFF " })).toBe(FRAMING_ONLY_CSP);
  });

  it("takes any other value as the whole policy", () => {
    expect(appShellCsp({ OMB_CSP: " default-src 'self'; frame-ancestors 'none' " })).toBe("default-src 'self'; frame-ancestors 'none'");
  });

  it("ignores a value a header cannot carry", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(appShellCsp({ OMB_CSP: "default-src 'self'\r\nset-cookie: x=1" })).toBe(APP_SHELL_CSP);
    expect(appShellCsp({ OMB_CSP: "default-src ‘self’" })).toBe(APP_SHELL_CSP);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
