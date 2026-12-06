import { describe, expect, it } from "vitest";
import { botRole, botSkills, botSummary, HOME_PRESETS, homeItems, swipeTarget } from "./home-items";
import { CREW_KINDS, crewFor, crewInRow, MASCOT_TINTS } from "./crew";
import { MAUS_COLOR_NAMES, type MausColor } from "@/lib/mascot";
import { placeId } from "../../../shared/place-ids";

const bot = (id: string, extra: Record<string, unknown> = {}) =>
  ({ id, name: `Bot ${id}`, description: "", title: "", color: "blue" as MausColor, ...extra });
const engine = (id: string) => ({ claude: "Claude", codex: "Codex" } as Record<string, string>)[id];

describe("homeItems", () => {
  it("shows the person's own bots in order, in their colour, each always as the same crew member", () => {
    const items = homeItems([bot("a", { description: "Writes the newsletter", color: "pink" }), bot("b", { title: "Researcher", color: "green" })]);
    expect(items.map((item) => item.kind === "bot" && item.botId)).toEqual(["a", "b"]);
    expect(items[0]).toMatchObject({ name: "Bot a", description: "Writes the newsletter", tint: MASCOT_TINTS.pink, crew: crewFor("a") });
    expect(items[1]).toMatchObject({ description: "Researcher", role: "Researcher", tint: MASCOT_TINTS.green });
    expect(homeItems([bot("a")])[0]?.crew).toBe(items[0]?.crew);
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

  it("offers the starters, each a ready bot to make, with the ready bot's own role and what it does", () => {
    const items = homeItems([bot("a", { hidden: true })]);
    expect(items.map((item) => item.kind)).toEqual(HOME_PRESETS.map(() => "preset"));
    expect(items.map((item) => item.name)).toEqual(["Right hand", "Fact finder", "Mail sorter", "Day planner"]);
    expect(items.map((item) => item.kind === "preset" && item.readyBotId)).toEqual(["assistant", "research", "inbox", "ops"]);
    expect(items.map((item) => item.role)).toEqual(["General assistant", "Researcher", "Email triage", "Operations"]);
    expect(items[2]?.skills).toEqual(["Flags what needs you", "Drafts replies"]);
    for (const item of items) {
      expect(item.description.length).toBeGreaterThan(10);
      expect(item.skills).toHaveLength(2);
    }
  });

  it("has a tint for every bot colour", () => {
    for (const color of MAUS_COLOR_NAMES) expect(MASCOT_TINTS[color]).toHaveLength(3);
  });
});

describe("botRole", () => {
  it("is the bot's own title, else its Chief of staff role, else the engine it runs on", () => {
    expect(botRole(bot("a", { title: " Travel agent " }))).toBe("Travel agent");
    expect(botRole(bot("a", { chiefOfStaff: true }))).toBe("Chief of Staff");
    expect(botRole(bot("a", { modelSelection: { instanceId: "codex", model: "x" } }), engine)).toBe("Runs on Codex");
    expect(botRole(bot("a", { modelSelection: { instanceId: "gone", model: "x" } }), engine)).toBe("Your bot");
  });
});

describe("botSkills", () => {
  it("names only what the bot's settings turn on, at most two", () => {
    expect(botSkills(bot("a", { memoryEnabled: false }))).toEqual([]);
    expect(botSkills(bot("a"))).toEqual(["Remembers context"]);
    expect(botSkills(bot("a", { browser: true, computer: "cloud" }))).toEqual(["Browses the web", "Works in the cloud"]);
    expect(botSkills(bot("a", { connectorTools: { gmail: {}, github: {} }, browser: true }))).toEqual(["Uses 2 apps", "Browses the web"]);
    expect(botSkills(bot("a", { connectorTools: { gmail: {} }, memoryEnabled: false }))).toEqual(["Uses 1 app"]);
  });

  it("adds the engine when the role does not already name it", () => {
    const on = { modelSelection: { instanceId: "claude", model: "x" }, memoryEnabled: false };
    expect(botSkills(bot("a", { ...on, title: "Planner" }), engine)).toEqual(["Runs on Claude"]);
    expect(botSkills(bot("a", on), engine)).toEqual([]);
  });
});

describe("crew", () => {
  it("spreads keys over the whole crew", () => {
    const seen = new Set(Array.from({ length: 40 }, (_, i) => crewFor(`bot-${i}`)));
    expect([...seen].sort()).toEqual([...CREW_KINDS].sort());
  });

  it("never puts the same member on two cards in a row", () => {
    const keys = Array.from({ length: 60 }, (_, i) => `bot-${i % 7}`);
    const row = crewInRow(keys);
    for (let i = 1; i < row.length; i++) expect(row[i]).not.toBe(row[i - 1]);
    expect(crewInRow(["a", "a"])).toEqual([crewFor("a"), CREW_KINDS[(CREW_KINDS.indexOf(crewFor("a")) + 1) % CREW_KINDS.length]]);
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
  it("turns a card past a quarter of its width or on a flick, and stays put otherwise", () => {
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
