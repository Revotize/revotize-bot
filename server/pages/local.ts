// Public pages kept on this server and served at /p/<id>/, for a self-hosted install with no pages Worker. Anyone who
// has the link (an unguessable 128-bit id) and can reach this server opens the page; nothing else changes about access.
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { extname } from "node:path";
import { PAGE_FILE_EXTENSIONS, PAGE_ID, PAGE_MAX_BYTES, PAGE_MAX_FILES } from "../../shared/published-page.ts";
import { pageFilePath } from "../page-files.ts";
import type { PageFile } from "./bundle.ts";
import type { PagesClient, PagesFailure, PageUsage } from "./client.ts";
import { PublishedPageFiles } from "./owner-files.ts";

export const LOCAL_PAGE_PREFIX = "/p/";
/** A request for a locally served page, which the app shell must not answer. */
export const isLocalPagePath = (path: string): boolean => path.startsWith(LOCAL_PAGE_PREFIX);
export const LOCAL_PAGE_LIMIT = 1000;

/** True when `OMB_LOCAL_PAGES=1` asks for pages served by this server whatever else is configured. */
export const localPagesForced = (env: NodeJS.ProcessEnv = process.env) => env.OMB_LOCAL_PAGES === "1";

const refused = (message: string): PagesFailure => ({ ok: false, reason: "refused", message });

/** Why the pages Worker would refuse these files, by the same limits; null when they can be published. */
export function localPageRefusal(files: readonly PageFile[]): string | null {
  if (files.length > PAGE_MAX_FILES) return `A page can have at most ${PAGE_MAX_FILES} files.`;
  if (files.reduce((sum, file) => sum + file.data.byteLength, 0) > PAGE_MAX_BYTES) return `A page can be at most ${PAGE_MAX_BYTES} bytes.`;
  for (const file of files) {
    if (pageFilePath(file.path) !== file.path || !PAGE_FILE_EXTENSIONS.has(extname(file.path).slice(1).toLowerCase())) return `A page can't carry ${file.path}.`;
  }
  return files.some((file) => file.path === "index.html") ? null : "The page has no index.html at its top.";
}

export class LocalPages {
  readonly files: PublishedPageFiles;
  private readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    this.files = new PublishedPageFiles(dir);
  }

  count(): number {
    try {
      return readdirSync(this.dir).filter((name) => PAGE_ID.test(name)).length;
    } catch {
      return 0;
    }
  }

  usage(): PageUsage {
    return { pages: this.count(), limit: LOCAL_PAGE_LIMIT };
  }
}

/** The pages client used while `useLocal()` holds: pages are written under the data folder instead of uploaded. A page
 * already kept here is updated or removed here even after a Worker is configured; any other goes to `remote`. */
export function createLocalPagesClient(options: { pages: LocalPages; remote: PagesClient; useLocal: () => boolean; origin: () => string | null }): PagesClient {
  const { pages, remote } = options;
  const url = (pageId: string) => `${(options.origin() ?? "").replace(/\/+$/, "")}${LOCAL_PAGE_PREFIX}${pageId}/`;
  return {
    async publish(input, call = {}) {
      const kept = input.pageId !== undefined && pages.files.has(input.pageId);
      if (!kept && !options.useLocal()) return remote.publish(input, call);
      const why = localPageRefusal(input.files);
      if (why) return refused(why);
      if (!kept && pages.count() >= LOCAL_PAGE_LIMIT) {
        return { ok: false, reason: "limit", message: `This server keeps at most ${LOCAL_PAGE_LIMIT} pages. Unpublish one first.`, usage: pages.usage() };
      }
      call.assertActive?.();
      if (call.signal?.aborted) return { ok: false, reason: "unavailable", message: "The request was stopped before the page changed." };
      const pageId = kept ? input.pageId! : randomBytes(16).toString("hex");
      const page = { pageId, url: url(pageId) };
      input.beforeUpload(page);
      try {
        pages.files.save(pageId, input.files);
      } catch {
        return { ok: false, reason: "unavailable", message: "The page couldn't be saved on this server. Check that its data folder has room, then ask again." };
      }
      return { ok: true, ...page, usage: pages.usage(), badge: false };
    },
    async unpublish(pageId, call = {}) {
      if (!pages.files.has(pageId)) return options.useLocal() ? { ok: false, reason: "gone", message: "That page no longer exists." } : remote.unpublish(pageId, call);
      call.assertActive?.();
      pages.files.remove(pageId);
      return { ok: true, pageId, usage: pages.usage() };
    },
  };
}
