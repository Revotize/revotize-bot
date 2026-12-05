import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";

const BUILD_ID_LINE = 'const BUILD_ID = "dev";';
const BUILD_ASSETS_LINE = "const BUILD_ASSETS = [];";

/** The /assets/ files the built page names: its entry script, styles and preloaded chunks. */
export function pageAssets(html: string): string[] {
  return [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]!))];
}

export function stampServiceWorker(source: string, buildId: string, assets: readonly string[]): string {
  if (!source.includes(BUILD_ID_LINE) || !source.includes(BUILD_ASSETS_LINE)) throw new Error("sw.js: build markers not found");
  return source
    .replace(BUILD_ID_LINE, `const BUILD_ID = ${JSON.stringify(buildId)};`)
    .replace(BUILD_ASSETS_LINE, `const BUILD_ASSETS = ${JSON.stringify(assets)};`);
}

/** Gives the copied public/sw.js a cache name that changes with every build's output, and the page's assets to precache. */
export function serviceWorkerBuild(version: string): Plugin {
  let outDir = "dist";
  let buildId = version;
  return {
    name: "service-worker-build",
    apply: "build",
    configResolved: (config) => void (outDir = resolve(config.root, config.build.outDir)),
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).sort().join("\n");
      buildId = `${version}-${createHash("sha256").update(files).digest("hex").slice(0, 12)}`;
    },
    closeBundle() {
      const worker = join(outDir, "sw.js");
      if (!existsSync(worker)) return;
      const page = join(outDir, "index.html");
      const assets = existsSync(page) ? pageAssets(readFileSync(page, "utf8")) : [];
      writeFileSync(worker, stampServiceWorker(readFileSync(worker, "utf8"), buildId, assets));
    },
  };
}
