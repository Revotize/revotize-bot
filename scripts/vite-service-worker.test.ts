import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pageAssets, stampServiceWorker } from "./vite-service-worker.ts";

describe("the service worker's build stamp", () => {
  it("names the build and the page's assets in public/sw.js", () => {
    const source = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
    const stamped = stampServiceWorker(source, "0.1.195-abc", ["/assets/index-1.js"]);
    expect(stamped).toContain('const BUILD_ID = "0.1.195-abc";');
    expect(stamped).toContain('const BUILD_ASSETS = ["/assets/index-1.js"];');
  });

  it("refuses a worker without its markers", () => {
    expect(() => stampServiceWorker("self.x = 1;", "id", [])).toThrow(/markers/);
  });

  it("reads the built page's scripts, styles and preloads once each", () => {
    const html = '<script type="module" src="/assets/index-1.js"></script><link rel="modulepreload" href="/assets/vendor-react-2.js"><link rel="stylesheet" href="/assets/index-3.css"><link rel="icon" href="/app-icon.svg"><script src="/assets/index-1.js"></script>';
    expect(pageAssets(html)).toEqual(["/assets/index-1.js", "/assets/vendor-react-2.js", "/assets/index-3.css"]);
  });
});
