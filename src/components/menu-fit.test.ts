import { describe, expect, it } from "vitest";
import { fitInViewport } from "./menu-fit";

const viewport = { width: 1280, height: 600 };

describe("fitInViewport", () => {
  it("keeps a menu where it was asked when it fits", () => {
    expect(fitInViewport({ x: 8, y: 100 }, { width: 256, height: 290 }, viewport)).toEqual({ left: 8, top: 100 });
  });

  it("lifts a tall menu opened low so its last item stays on screen", () => {
    expect(fitInViewport({ x: 8, y: 386 }, { width: 256, height: 290 }, viewport)).toEqual({ left: 8, top: 302 });
  });

  it("pulls a menu in from the right edge and never above the top edge", () => {
    expect(fitInViewport({ x: 1200, y: 50 }, { width: 256, height: 900 }, viewport)).toEqual({ left: 1016, top: 8 });
  });
});
