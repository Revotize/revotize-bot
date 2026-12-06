import { describe, expect, it } from "vitest";
import { botSummary, HOME_PRESETS, homeItems, MASCOT_GRADIENTS, swipeTarget } from "./home-items";
import { MAUS_COLOR_NAMES, type MausColor } from "@/lib/mascot";
import { placeId } from "../../../shared/place-ids";

const bot = (id: string, extra: Partial<{ name: string; description: string; title: string; soul: string; color: MausColor; hidden: boolean }> = {}) =>
  ({ id, name: `Bot ${id}`, description: "", title: "", color: "blue" as MausColor, ...extra });

describe("homeItems", () => {
  it("shows the person's own bots in order, in their colour", () => {
    const items = homeItems([bot("a", { description: "Writes the newsletter", color: "pink" }), bot("b", { title: "Researcher", color: "green" })]);
    expect(items.map((item) => item.kind === "bot" && item.botId)).toEqual(["a", "b"]);
    expect(items[0]).toMatchObject({ name: "Bot a", description: "Writes the newsletter", gradient: MASCOT_GRADIENTS.pink });
    expect(items[1]).toMatchObject({ description: "Researcher", gradient: MASCOT_GRADIENTS.green });
  });

  it("leaves out hidden bots and bots open in place", () => {
    const items = homeItems([bot("a", { hidden: true }), bot(placeId("x")), bot("c")]);
    expect(items.map((item) => item.key)).toEqual(["bot:c"]);
  });

  it("leaves out the starter bot its Hide switch took off the sidebar", () => {
    const starter = { ...bot("m", { name: "Revo" }), defaultBot: { person: "" }, sidebarHidden: true };
    expect(homeItems([starter, bot("c")]).map((item) => item.key)).toEqual(["bot:c"]);
    expect(homeItems([starter])[0]?.kind).toBe("preset");
  });

  it("offers the starters, each a ready bot to make, when there are no bots", () => {
    const items = homeItems([bot("a", { hidden: true })]);
    expect(items.map((item) => item.kind)).toEqual(HOME_PRESETS.map(() => "preset"));
    expect(items.map((item) => item.name)).toEqual(["Chief of Staff", "Research Scout", "Inbox Ranger", "Focus Coach"]);
    expect(items.map((item) => item.kind === "preset" && item.readyBotId)).toEqual(["assistant", "research", "inbox", "ops"]);
    for (const item of items) expect(item.description.length).toBeGreaterThan(10);
  });

  it("has a gradient for every bot colour", () => {
    for (const color of MAUS_COLOR_NAMES) expect(MASCOT_GRADIENTS[color]).toHaveLength(2);
  });
});

describe("botSummary", () => {
  it("falls back from description to title to the first sentence of the instructions", () => {
    expect(botSummary({ description: " Plans trips ", title: "x", soul: "y" })).toBe("Plans trips");
    expect(botSummary({ description: "", title: "Travel agent", soul: "y" })).toBe("Travel agent");
    expect(botSummary({ description: "", title: "", soul: "You are a careful planner. You check twice." })).toBe("A careful planner.");
    expect(botSummary({ description: "", title: "", soul: "" })).toBe("Ready when you are.");
  });

  it("keeps it to one short line", () => {
    const summary = botSummary({ description: "word ".repeat(60), title: "", soul: "" });
    expect(summary.length).toBeLessThanOrEqual(90);
    expect(summary.endsWith("…")).toBe(true);
  });
});

describe("swipeTarget", () => {
  const base = { index: 1, count: 4, width: 400, velocity: 0 };
  it("turns a page past a quarter of a card or on a flick, and stays put otherwise", () => {
    expect(swipeTarget({ ...base, dx: -120 })).toBe(2);
    expect(swipeTarget({ ...base, dx: 120 })).toBe(0);
    expect(swipeTarget({ ...base, dx: -40 })).toBe(1);
    expect(swipeTarget({ ...base, dx: -40, velocity: -0.9 })).toBe(2);
  });
  it("never runs past either end", () => {
    expect(swipeTarget({ ...base, index: 3, dx: -300 })).toBe(3);
    expect(swipeTarget({ ...base, index: 0, dx: 300 })).toBe(0);
  });
});
