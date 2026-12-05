// GET /p/<id>/<file>: a published page kept on this server. It answers ahead of the sign-in gate, since its link is the
// whole of its authority. Security: every answer carries a sandbox CSP, so the page runs in an opaque origin and can
// reach neither the app's cookies nor its API although it is served from the app's own origin.
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import { BOT_HTML_CSP } from "../../shared/app-frame/csp.ts";
import { PAGE_FILE_TYPES } from "../../shared/published-page.ts";
import { pageFilePath } from "../page-files.ts";
import { LOCAL_PAGE_PREFIX, type LocalPages } from "../pages/local.ts";
import { requestOrigin } from "../request-auth.ts";

const LOCAL_PAGE_PATH = /^\/p\/([a-z0-9]{20,63})(\/.*)?$/;

/** BOT_HTML_CSP, with the page's own folder (and nothing else of this server) allowed for its files. */
export function localPageCsp(origin: string, pageId: string): string {
  const own = `${origin}${LOCAL_PAGE_PREFIX}${pageId}/`;
  return BOT_HTML_CSP.split("; ").map((directive) => {
    if (/^(script|style|font|img|media|connect|worker)-src /.test(directive)) return `${directive} ${own}`;
    return directive === "default-src 'none'" ? `default-src ${own}` : directive;
  }).join("; ").concat("; sandbox allow-scripts allow-forms allow-modals allow-downloads allow-top-navigation-by-user-activation");
}

const answer = (res: ServerResponse, status: number, text: string, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store", ...headers });
  res.end(text);
};

/** True when the request was a /p/ page's and is answered; false leaves it to the rest of the server. */
export function serveLocalPage(pages: LocalPages, req: IncomingMessage, res: ServerResponse, path: string, method: string): boolean {
  if (!path.startsWith(LOCAL_PAGE_PREFIX)) return false;
  const match = LOCAL_PAGE_PATH.exec(path);
  if (!match) return answer(res, 404, "Not found."), true;
  if (method !== "GET" && method !== "HEAD") return answer(res, 405, "Read only.", { allow: "GET, HEAD" }), true;
  const pageId = match[1]!, rest = match[2];
  if (!pages.files.has(pageId)) return answer(res, 404, "Not found."), true;
  if (rest === undefined) {
    const at = req.url?.indexOf("?") ?? -1;
    return answer(res, 308, "Moved.", { location: `${LOCAL_PAGE_PREFIX}${pageId}/${at >= 0 ? req.url!.slice(at) : ""}` }), true;
  }
  const raw = rest.slice(1);
  const file = pageFilePath(raw === "" || raw.endsWith("/") ? `${raw}index.html` : raw);
  if (file === null) return answer(res, 400, "Not a file of this page."), true;
  const body = pages.files.read(pageId, file);
  if (!body) return answer(res, 404, "Not found."), true;
  res.writeHead(200, {
    "content-type": PAGE_FILE_TYPES[extname(file).slice(1).toLowerCase()] ?? "application/octet-stream",
    "content-length": String(body.byteLength),
    "content-security-policy": localPageCsp(requestOrigin(req) ?? "http://127.0.0.1", pageId),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "cache-control": "public, max-age=60",
    // The page's own sandbox (an opaque, "null" origin) may read its files across origins; no site may.
    ...(req.headers.origin === "null" ? { "access-control-allow-origin": "null", vary: "origin" } : { vary: "origin" }),
  });
  res.end(method === "HEAD" ? undefined : body);
  return true;
}
