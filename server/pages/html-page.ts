// Security: publish_page's `html` is written only to pages/<name>/index.html in the bot's working folder, by the real path
// of the folder written to, and never through a link.
import { constants } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { join } from "node:path";

import { PAGE_ID, PAGE_MAX_BYTES } from "../../shared/published-page.ts";
import { canonicalRoots, containedBy } from "./bundle.ts";

export const pageFolderName = (title: string, pageId?: string) =>
  (pageId && PAGE_ID.test(pageId) ? pageId : null) ?? (title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "") || "page");

/** Writes `html` as the page folder's index.html and answers the folder, or a sentence saying why it could not. */
export async function writeHtmlPage(html: string, title: string, pageId: string | undefined, roots: readonly string[]): Promise<{ folder: string } | string> {
  const bytes = Buffer.byteLength(html);
  if (bytes > PAGE_MAX_BYTES) return `The page is ${bytes} bytes; a page can be at most ${PAGE_MAX_BYTES}.`;
  const [working] = await canonicalRoots(roots);
  if (!working) return "There is no working folder to keep the page in.";
  try {
    let folder = working;
    for (const name of ["pages", pageFolderName(title, pageId)]) {
      await mkdir(join(folder, name), { recursive: true });
      folder = await realpath(join(folder, name));
      if (!containedBy(working, folder)) return "The page's folder leads outside your working folder.";
    }
    const file = join(folder, "index.html");
    if (await lstat(file).then((info) => !info.isFile(), () => false)) return `${file} is not a plain file.`;
    const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0));
    try {
      await handle.writeFile(html);
    } finally {
      await handle.close();
    }
    return { folder };
  } catch {
    return "The page could not be written to your working folder.";
  }
}
