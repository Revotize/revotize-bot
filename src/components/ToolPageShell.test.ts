// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { ToolPageHeader } from "./ToolPageShell";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function backButton(besideSidebar?: boolean): HTMLButtonElement {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(createElement(ToolPageHeader, { backLabel: "Back", onBack: () => {}, besideSidebar, children: "Alerts" })));
  const back = host.querySelector<HTMLButtonElement>("[data-tool-page-back]")!;
  const copy = back.cloneNode(true) as HTMLButtonElement;
  act(() => root.unmount());
  host.remove();
  return copy;
}

describe("the tool page's back arrow", () => {
  it("gives way on a phone to the shell's back button beside the sidebar", () => {
    expect(backButton().classList.contains("max-md:hidden")).toBe(true);
  });

  it("stays at every width when the page has the whole window", () => {
    expect(backButton(false).classList.contains("max-md:hidden")).toBe(false);
  });
});
