import type { Bot } from "@/state/store";
import type { MausColor } from "@/lib/mascot";
import { isPlaceId } from "@/lib/place-chat";
import { hiddenFromSidebar } from "@/lib/default-bot";
import { readyBot, readyBotCopy } from "@/lib/ready-bots";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { crewInRow, MASCOT_TINTS, type CrewKind, type MascotTint } from "./crew";

interface Card { key: string; name: string; description: string; role: string; skills: string[]; crew: CrewKind; tint: MascotTint }

export type HomeItem = Card & ({ kind: "bot"; botId: string } | { kind: "preset"; readyBotId: string });

/** Starters offered before the person has a bot: each opens the ready-bot review, which makes the bot for real. Its
 * skills say what that ready bot does. */
export const HOME_PRESETS: ReadonlyArray<{ readyBotId: string; nameKey: LocaleKey; skills: readonly [LocaleKey, LocaleKey]; crew: CrewKind; color: MausColor }> = [
  { readyBotId: "assistant", nameKey: "phoneHome.preset.rightHand", skills: ["phoneHome.preset.assistant.skill1", "phoneHome.preset.assistant.skill2"], crew: "pip", color: "purple" },
  { readyBotId: "research", nameKey: "phoneHome.preset.factFinder", skills: ["phoneHome.preset.research.skill1", "phoneHome.preset.research.skill2"], crew: "dot", color: "green" },
  { readyBotId: "inbox", nameKey: "phoneHome.preset.mailSorter", skills: ["phoneHome.preset.inbox.skill1", "phoneHome.preset.inbox.skill2"], crew: "zu", color: "blue" },
  { readyBotId: "ops", nameKey: "phoneHome.preset.dayPlanner", skills: ["phoneHome.preset.ops.skill1", "phoneHome.preset.ops.skill2"], crew: "mo", color: "yellow" },
];

const SUMMARY_MAX = 90;
const ROLE_MAX = 28;

/** One line for a bot: its description, else its title, else the first sentence of its instructions. */
export function botSummary(bot: Pick<Bot, "description" | "title" | "soul">): string {
  const own = bot.description?.trim() || bot.title?.trim();
  if (own) return clip(own, SUMMARY_MAX);
  const first = bot.soul?.trim().split(/(?<=[.!?])\s|\n/)[0]?.replace(/^You are\s+/i, "").trim();
  return first ? clip(first.charAt(0).toUpperCase() + first.slice(1), SUMMARY_MAX) : t("phoneHome.botFallback");
}

function clip(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ");
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

type HomeBot = Pick<Bot, "id" | "name" | "description" | "title" | "soul" | "color" | "hidden" | "defaultBot" | "sidebarHidden">
  & Partial<Pick<Bot, "chiefOfStaff" | "modelSelection" | "browser" | "computer" | "memoryEnabled" | "xResearch" | "connectorTools">>;

/** An AI engine's display name by its instance id, when the app has read the list. */
export type EngineName = (instanceId: string) => string | undefined;

/** What the bot is for: its own title, else its Chief of staff role, else the engine it runs on. */
export function botRole(bot: HomeBot, engine: EngineName = () => undefined): string {
  const title = bot.title?.trim();
  if (title) return clip(title, ROLE_MAX);
  if (bot.chiefOfStaff) return t("phoneHome.role.chief");
  const on = bot.modelSelection && engine(bot.modelSelection.instanceId);
  return on ? t("phoneHome.role.engine", { engine: on }) : t("phoneHome.role.yours");
}

const COMPUTER: Partial<Record<NonNullable<Bot["computer"]>, LocaleKey>> = {
  cloud: "phoneHome.skill.cloud", vm: "phoneHome.skill.vm", local: "phoneHome.skill.local", off: "phoneHome.skill.chatOnly",
};

/** Up to two things the bot's settings let it do, most particular first. */
export function botSkills(bot: HomeBot, engine: EngineName = () => undefined): string[] {
  const skills: string[] = [];
  const apps = bot.connectorTools ? Object.keys(bot.connectorTools).length : 0;
  if (apps > 0) skills.push(t(apps === 1 ? "phoneHome.skill.app" : "phoneHome.skill.apps", { n: apps }));
  if (bot.browser) skills.push(t("phoneHome.skill.browser"));
  if (bot.xResearch) skills.push(t("phoneHome.skill.x"));
  const computer = bot.computer && COMPUTER[bot.computer];
  if (computer) skills.push(t(computer));
  if (bot.memoryEnabled !== false) skills.push(t("phoneHome.skill.memory"));
  const on = bot.modelSelection && engine(bot.modelSelection.instanceId);
  const roleNamesEngine = !bot.title?.trim() && !bot.chiefOfStaff;
  if (on && !roleNamesEngine) skills.push(t("phoneHome.skill.engine", { engine: on }));
  return skills.slice(0, 2);
}

/** The deck: the bots the sidebar lists, or the starters when it lists none. */
export function homeItems(bots: readonly HomeBot[], viewer?: string | null, engine?: EngineName): HomeItem[] {
  const own = bots.filter((bot) => !bot.hidden && !isPlaceId(bot.id) && !hiddenFromSidebar(bot, viewer));
  if (own.length > 0) {
    const crew = crewInRow(own.map((bot) => bot.id));
    return own.map((bot, i) => ({
      kind: "bot", key: `bot:${bot.id}`, botId: bot.id, name: bot.name.trim() || t("phoneHome.unnamed"),
      description: botSummary(bot), role: botRole(bot, engine), skills: botSkills(bot, engine),
      crew: crew[i]!, tint: MASCOT_TINTS[bot.color] ?? MASCOT_TINTS.purple,
    }));
  }
  return HOME_PRESETS.flatMap(({ readyBotId, nameKey, skills, crew, color }) => {
    const ready = readyBot(readyBotId);
    if (!ready) return [];
    const copy = readyBotCopy(ready);
    return [{
      kind: "preset" as const, key: `preset:${readyBotId}`, readyBotId, name: t(nameKey), description: clip(copy.description, SUMMARY_MAX),
      role: clip(copy.title, ROLE_MAX), skills: skills.map((key) => t(key)), crew, tint: MASCOT_TINTS[color],
    }];
  });
}

/** The index after a swipe of `dx` pixels on a card `width` wide: a quarter of a card, or a flick, turns the page. */
export function swipeTarget({ index, count, dx, width, velocity }: { index: number; count: number; dx: number; width: number; velocity: number }): number {
  const turn = Math.abs(dx) > width / 4 || Math.abs(velocity) > 0.5;
  const step = turn ? (dx < 0 ? 1 : -1) : 0;
  return Math.min(count - 1, Math.max(0, index + step));
}
