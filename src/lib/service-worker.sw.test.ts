import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

type Route = "pass" | "page" | "immutable" | "static";
interface FakeRequest { method: string; url: string; mode: string; headers: Headers }
interface Worker {
  swRoute(request: FakeRequest, origin: string): Route;
  swCacheable(response: { status: number; type: string; redirected: boolean; headers: Headers }): boolean;
}

const ORIGIN = "https://bot.example.com";
const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");

function loadWorker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const self = { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener), location: { origin: ORIGIN } };
  const context = { self, URL, Request, Response, Headers, caches: {}, fetch: vi.fn() } as Record<string, unknown>;
  runInNewContext(source, context);
  return { worker: context as unknown as Worker, listeners };
}

const { worker, listeners } = loadWorker();

function request(path: string, init: { method?: string; mode?: string; headers?: Record<string, string>; origin?: string } = {}): FakeRequest {
  return { method: init.method ?? "GET", url: `${init.origin ?? ORIGIN}${path}`, mode: init.mode ?? "cors", headers: new Headers(init.headers) };
}
const route = (path: string, init?: Parameters<typeof request>[1]) => worker.swRoute(request(path, init), ORIGIN);

describe("the service worker's routing", () => {
  it("never touches the API, hooks, pairing, sign-in or the worker itself", () => {
    for (const path of ["/api/config", "/api", "/hooks/github", "/pair", "/pair?code=1", "/pair/x", "/.well-known/openmausbot/environment", "/auth/callback", "/sw.js"]) {
      expect(route(path), path).toBe("pass");
      expect(route(path, { mode: "navigate" }), path).toBe("pass");
    }
  });

  it("never touches a write, another origin, a credentialed request or a websocket", () => {
    expect(route("/assets/index-abc.js", { method: "POST" })).toBe("pass");
    expect(route("/", { method: "POST", mode: "navigate" })).toBe("pass");
    expect(route("/assets/index-abc.js", { origin: "https://cdn.example.net" })).toBe("pass");
    expect(route("/", { mode: "navigate", origin: "http://bot.example.com" })).toBe("pass");
    expect(route("/assets/index-abc.js", { headers: { authorization: "Bearer x" } })).toBe("pass");
    expect(route("/ws", { headers: { upgrade: "websocket" } })).toBe("pass");
  });

  it("serves pages network first, hashed assets from the cache, and icons refreshed in the background", () => {
    expect(route("/", { mode: "navigate" })).toBe("page");
    expect(route("/settings", { mode: "navigate" })).toBe("page");
    expect(route("/assets/index-abc.js")).toBe("immutable");
    expect(route("/assets/inter-latin.woff2")).toBe("immutable");
    expect(route("/app-icon-192.png")).toBe("static");
    expect(route("/manifest.webmanifest")).toBe("static");
    expect(route("/settings")).toBe("pass");
    expect(route("/files/report.png")).toBe("pass");
  });

  it("caches only plain same-origin 200s the server lets it keep", () => {
    const response = (status: number, type = "basic", headers: Record<string, string> = {}, redirected = false) => ({ status, type, redirected, headers: new Headers(headers) });
    expect(worker.swCacheable(response(200))).toBe(true);
    expect(worker.swCacheable(response(206))).toBe(false);
    expect(worker.swCacheable(response(404))).toBe(false);
    expect(worker.swCacheable(response(200, "opaque"))).toBe(false);
    expect(worker.swCacheable(response(200, "basic", {}, true))).toBe(false);
    expect(worker.swCacheable(response(200, "basic", { "cache-control": "no-store" }))).toBe(false);
    expect(worker.swCacheable(response(200, "basic", { "cache-control": "private, max-age=60" }))).toBe(false);
  });

  it("leaves a request it passes to the browser without answering it", () => {
    const respondWith = vi.fn();
    listeners.get("fetch")!({ request: request("/api/config"), respondWith });
    listeners.get("fetch")!({ request: request("/pair", { mode: "navigate" }), respondWith });
    expect(respondWith).not.toHaveBeenCalled();
    listeners.get("fetch")!({ request: request("/", { mode: "navigate" }), respondWith });
    expect(respondWith).toHaveBeenCalledTimes(1);
  });
});
