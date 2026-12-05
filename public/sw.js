// App-shell and offline cache for the web app.
//
// Security invariant: nothing that carries a session or reaches the server's
// API is ever read from or written to the cache. swRoute leaves those requests
// alone entirely (no respondWith), so the browser handles them as if there were
// no service worker.

// The build stamps these two lines; each deploy gets a new cache and the old
// ones are deleted on activate.
const BUILD_ID = "dev";
const BUILD_ASSETS = [];

const CACHE_PREFIX = "omb-sw-";
const CACHE = CACHE_PREFIX + BUILD_ID;
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/app-icon.svg", "/app-icon-192.png", "/app-icon-512.png", "/apple-touch-icon.png"];
const NEVER = ["/api", "/hooks", "/pair", "/.well-known", "/auth", "/sw.js"];
const STATIC_FILE = /^\/[^/]+\.(?:png|svg|ico|webp|woff2?|webmanifest)$/;

/**
 * How the worker answers a request: "pass" (never touched), "page" (network
 * first, the cached shell offline), "immutable" (content-hashed, cache first) or
 * "static" (cached, refreshed in the background).
 * @param {{ method: string, url: string, mode: string, headers: { has(name: string): boolean } }} request
 * @param {string} origin
 * @returns {"pass" | "page" | "immutable" | "static"}
 */
function swRoute(request, origin) {
  if (request.method !== "GET") return "pass";
  const url = new URL(request.url);
  if (url.origin !== origin) return "pass";
  if (request.headers.has("authorization") || request.headers.has("upgrade")) return "pass";
  const path = url.pathname;
  if (NEVER.some((prefix) => path === prefix || path.startsWith(prefix + "/"))) return "pass";
  if (request.mode === "navigate") return "page";
  if (path.startsWith("/assets/")) return "immutable";
  if (STATIC_FILE.test(path)) return "static";
  return "pass";
}

/**
 * @param {{ status: number, type: string, redirected: boolean, headers: { get(name: string): string | null } }} response
 */
function swCacheable(response) {
  return response.status === 200 && response.type === "basic" && !response.redirected
    && !/no-store|private/i.test(response.headers.get("cache-control") || "");
}

async function remember(request, response) {
  if (!swCacheable(response)) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(request, response);
  } catch {
    // A full or unavailable cache only costs the offline copy.
  }
}

async function precache() {
  await Promise.allSettled([...SHELL, ...BUILD_ASSETS].map(async (path) => {
    const request = new Request(path, { cache: "reload", credentials: "same-origin" });
    await remember(request, await fetch(request));
  }));
}

async function page(request) {
  try {
    return await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE);
    const shell = (await cache.match("/")) || (await cache.match("/index.html"));
    if (shell) return shell;
    throw error;
  }
}

async function immutable(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  await remember(request, response.clone());
  return response;
}

async function fresh(event) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request).then(async (response) => {
    await remember(event.request, response.clone());
    return response;
  });
  if (!hit) return refresh;
  event.waitUntil(refresh.catch(() => undefined));
  return hit;
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const route = swRoute(event.request, self.location.origin);
  if (route === "page") event.respondWith(page(event.request));
  else if (route === "immutable") event.respondWith(immutable(event.request));
  else if (route === "static") event.respondWith(fresh(event));
});
