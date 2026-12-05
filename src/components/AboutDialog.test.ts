import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { appVersion } from "@/lib/app-links";
import { setLocale } from "@/lib/i18n";
import { AboutDialog, aboutVersionLines, LicensesPanel } from "./AboutDialog";

function about(page: object): string {
  vi.stubGlobal("window", page);
  return renderToStaticMarkup(createElement(AboutDialog, { open: true, onClose: () => {} }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  setLocale("en");
});

describe("About", () => {
  it("in the app on this computer, shows the app's own version on one line", () => {
    const html = about({ ogb: { platform: "darwin", app: { version: "0.1.127", ownPage: true } }, location: { host: "127.0.0.1:8799" } });
    expect(html).toContain(">Version 0.1.127 · macOS</p>");
    expect(html).not.toContain("Connected to");
  });

  it("in the app on another server, shows the app's own version and names that server with the version it runs", () => {
    const html = about({ ogb: { platform: "darwin", app: { version: "0.1.127", ownPage: false } }, location: { host: "bots.example.test" } });
    expect(html).toContain(">Version 0.1.127 · macOS</p>");
    expect(html).toContain(`>Connected to bots.example.test · version ${appVersion()}</p>`);
  });

  it("in a browser, keeps the page's version on one line", () => {
    const html = about({ location: { host: "bots.example.test" } });
    expect(html).toContain(`>Version ${appVersion()}</p>`);
    expect(html).not.toContain("Connected to");
  });

  it("in an app too old to say which version it is, keeps the page's version as before", () => {
    const html = about({ ogb: { platform: "darwin" }, location: { host: "bots.example.test" } });
    expect(html).toContain(`>Version ${appVersion()} · macOS</p>`);
    expect(html).not.toContain("Connected to");
  });

  it("keeps the upstream project out of its tagline and offers the licenses beside the License link", () => {
    const html = about({ location: { host: "bots.example.test" } });
    expect(html).toContain("A desktop home for your agents: open source, Apache 2.0 licensed.");
    expect(html).not.toContain("built on");
    expect(html).not.toContain("OpenMausBot");
    expect(html).toMatch(/>License<\/button>[\s\S]*aria-expanded="false"[^>]*>Licenses<\/button>/);
    expect(html).not.toContain('id="about-licenses"');
  });

  it("the licenses view names Apache 2.0 and the project it is based on, with LICENSE and NOTICE", () => {
    const html = renderToStaticMarkup(createElement(LicensesPanel));
    expect(html).toContain("is licensed under the Apache License, Version 2.0. It is based on OpenMausBot");
    expect(html).toContain(">License</button>");
    expect(html).toContain(">NOTICE</button>");
  });

  it("names the server as it was saved, in the person's language", () => {
    const app = { version: "0.1.127", ownPage: false };
    expect(aboutVersionLines({ app, bundle: "0.1.116", platform: "macOS", server: "Office Mac" })).toEqual([
      "Version 0.1.127 · macOS",
      "Connected to Office Mac · version 0.1.116",
    ]);
    setLocale("de");
    expect(aboutVersionLines({ app, bundle: "0.1.116", platform: "macOS", server: "Office Mac" })).toEqual([
      "Version 0.1.127 · macOS",
      "Verbunden mit Office Mac · Version 0.1.116",
    ]);
  });
});
