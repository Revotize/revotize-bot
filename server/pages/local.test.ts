import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PAGE_MAX_BYTES } from "../../shared/published-page.ts";
import { PAGE_TOOL_DEFINITIONS } from "../drivers/agents-pages-tools.ts";
import { FAKE_DESKTOP_TOKEN, FAKE_TOKEN_URL, fakePagesService } from "../testing/fake-pages.ts";
import { applyIncludedPagesMessage } from "./access.ts";
import { pageFolderName } from "./html-page.ts";
import { localPagesForced } from "./local.ts";
import { createPublishedPages } from "./service.ts";

let dir: string, server: Server, origin: string;
let serve: ReturnType<typeof createPublishedPages>["serveFile"];

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "omb-local-pages-"));
  server = createServer((req, res) => {
    if (!serve(req, res, new URL(req.url ?? "/", "http://x").pathname, req.method ?? "GET")) { res.writeHead(418); res.end(); }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  applyIncludedPagesMessage({ type: "openmausbot:included-pages", access: null });
  await new Promise((done) => server.close(done));
  rmSync(dir, { recursive: true, force: true });
});

function setup(options: { localPages?: boolean; selfHosted?: boolean } = {}) {
  const service = fakePagesService({});
  const work = join(dir, "work");
  mkdirSync(join(work, "site", "img"), { recursive: true });
  writeFileSync(join(work, "site", "index.html"), "<!doctype html><h1>Report</h1>");
  writeFileSync(join(work, "site", "img", "a.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  const pages = createPublishedPages({ dataDir: join(dir, "data"), cloudHome: null, ...options, fetch: (input, init) => service.fetch(input, init),
    pageOrigin: () => "https://bot.tail.ts.net", patch: () => {} });
  serve = pages.serveFile;
  const publish = (path = "site") => pages.publisher.publish({ botId: "bot-1", threadId: "t1", path, title: "Report", roots: [work], post: () => "m1" });
  return { pages, service, work, publish };
}

/** Raw GET, so a path like /p/<id>/%2e%2e/x reaches the server unnormalised. */
function get(path: string): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: string }> {
  return new Promise((done, fail) => {
    request(`${origin}${path}`, { method: "GET" }, (res) => {
      let body = "";
      res.on("data", (chunk) => { body += chunk; });
      res.on("end", () => done({ status: res.statusCode ?? 0, headers: res.headers, body }));
    }).on("error", fail).end();
  });
}

const idOf = (url: string | undefined) => /\/p\/([a-f0-9]{32})\/$/.exec(url ?? "")?.[1] ?? "";

describe("pages kept on this server", () => {
  it("publishes to /p/<id>/ and serves it with a sandbox CSP, nosniff, no referrer and a short cache", async () => {
    const f = setup({ localPages: true });
    const outcome = await f.publish();
    expect(outcome.status).toBe(200);
    const id = idOf(outcome.card?.url);
    expect(outcome.card?.url).toBe(`https://bot.tail.ts.net/p/${id}/`);
    expect(f.service.minted).toEqual([]);
    const page = await get(`/p/${id}/`);
    expect(page.status).toBe(200);
    expect(page.body).toContain("<h1>Report</h1>");
    expect(page.headers["content-type"]).toMatch(/^text\/html/);
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["referrer-policy"]).toBe("no-referrer");
    expect(page.headers["cache-control"]).toBe("public, max-age=60");
    const csp = String(page.headers["content-security-policy"]);
    expect(csp).toContain("sandbox allow-scripts");
    expect(csp).not.toContain("allow-same-origin");
    expect(csp).toContain(`default-src ${origin}/p/${id}/`);
    expect((await get(`/p/${id}/img/a.svg`)).headers["content-type"]).toBe("image/svg+xml");
    const bare = await get(`/p/${id}`);
    expect([bare.status, bare.headers.location]).toEqual([308, `/p/${id}/`]);
  });

  it("answers 404 for an unknown or malformed id, and refuses traversal and writes", async () => {
    const f = setup({ localPages: true });
    const id = idOf((await f.publish()).card?.url);
    expect((await get(`/p/${"a".repeat(32)}/`)).status).toBe(404);
    expect((await get("/p/short/")).status).toBe(404);
    expect((await get("/p/")).status).toBe(404);
    expect((await get(`/p/${id}/%2e%2e/%2e%2e/published-pages.json`)).status).not.toBe(200);
    expect((await get(`/p/${id}/img%2f..%2f..%2fx.html`)).status).toBe(400);
    expect((await get(`/p/${id}/..%5cindex.html`)).status).toBe(400);
    expect((await get(`/p/${id}/missing.css`)).status).toBe(404);
    const post = await new Promise<number>((done) => request(`${origin}/p/${id}/`, { method: "POST" }, (res) => { res.resume(); done(res.statusCode ?? 0); }).end());
    expect(post).toBe(405);
  });

  it("stops serving a page once it is unpublished", async () => {
    const f = setup({ localPages: true });
    const id = idOf((await f.publish()).card?.url);
    expect((await get(`/p/${id}/`)).status).toBe(200);
    expect((await f.pages.publisher.unpublish({ pageId: id })).status).toBe(200);
    expect((await get(`/p/${id}/`)).status).toBe(404);
  });

  it("updates the same link when the same folder is published again", async () => {
    const f = setup({ localPages: true });
    const id = idOf((await f.publish()).card?.url);
    writeFileSync(join(f.work, "site", "index.html"), "<h1>v2</h1>");
    expect(idOf((await f.publish()).card?.url)).toBe(id);
    expect((await get(`/p/${id}/`)).body).toContain("v2");
  });

  it("refuses a page over the Worker's size cap and keeps nothing", async () => {
    const f = setup({ localPages: true });
    writeFileSync(join(f.work, "site", "big.png"), Buffer.alloc(PAGE_MAX_BYTES + 1));
    const outcome = await f.publish();
    expect(outcome.status).toBe(413);
    expect(f.pages.store.list()).toEqual([]);
  });

  it("publishes here when OMB_LOCAL_PAGES=1 even with a signed-in desktop, and the catalog offers publish_page", async () => {
    expect(localPagesForced({ OMB_LOCAL_PAGES: "1" })).toBe(true);
    expect(localPagesForced({})).toBe(false);
    applyIncludedPagesMessage({ type: "openmausbot:included-pages", access: { url: FAKE_TOKEN_URL, token: FAKE_DESKTOP_TOKEN } });
    const f = setup({ localPages: true });
    expect((await f.publish()).status).toBe(200);
    expect(f.service.minted).toEqual([]);
    expect(PAGE_TOOL_DEFINITIONS.map((tool) => tool.name)).toContain("publish_page");
  });

  it("uses the pages Worker when a desktop is signed in and local pages are not asked for", async () => {
    applyIncludedPagesMessage({ type: "openmausbot:included-pages", access: { url: FAKE_TOKEN_URL, token: FAKE_DESKTOP_TOKEN } });
    const f = setup({ localPages: false, selfHosted: false });
    expect((await f.publish()).status).toBe(200);
    expect(f.service.minted.length).toBe(1);
  });

  it("publishes publish_page's html from the bot's working folder, and the same title again updates the link", async () => {
    const f = setup({ localPages: true });
    const sent: { status?: number; body?: { text?: string; error?: string } } = {};
    const call = (body: unknown) => f.pages.internal({ method: "POST", path: "/api/internal/pages/publish", res: {} as never, botId: "bot-1", threadId: "t1",
      json: ((_res: unknown, status: number, out: typeof sent.body) => { sent.status = status; sent.body = out; }) as never,
      readBody: async () => body, folders: async () => ({ roots: [f.work], vmWorkspace: null }), post: () => "m1", requireActive: () => {}, signal: new AbortController().signal });
    await call({ html: "<!doctype html><h1>Inline</h1>", title: "Bake Sale!" });
    expect(sent.status).toBe(200);
    const id = /\/p\/([a-f0-9]{32})\//.exec(sent.body?.text ?? "")?.[1] ?? "";
    expect((await get(`/p/${id}/`)).body).toContain("<h1>Inline</h1>");
    expect(readFileSync(join(f.work, "pages", "bake-sale", "index.html"), "utf8")).toContain("Inline");
    await call({ html: "<h1>v2</h1>", title: "Bake Sale!" });
    expect(sent.body?.text).toContain(id);
    expect((await get(`/p/${id}/`)).body).toContain("v2");
    for (const body of [{ title: "None" }, { path: "site", html: "<p>x</p>", title: "Both" }, { html: "x".repeat(PAGE_MAX_BYTES + 1), title: "Big" }]) {
      await call(body);
      expect(sent.status).toBe(400);
    }
  });

  it("names an html page's folder by a valid page_id or else by its title, never by a path", () => {
    expect(pageFolderName("Report", "abcdefghijklmnopqrstuvwxyz")).toBe("abcdefghijklmnopqrstuvwxyz");
    expect(pageFolderName("../../etc", "../../etc")).toBe("etc");
    expect(pageFolderName("!!!")).toBe("page");
  });
});
