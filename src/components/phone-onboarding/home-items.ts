import type { Bot } from "@/state/store";
import type { MausColor } from "@/lib/mascot";
import { isPlaceId } from "@/lib/place-chat";
import { hiddenFromSidebar } from "@/lib/default-bot";
import { readyBot, readyBotCopy } from "@/lib/ready-bots";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

/** Two stops of a mascot's gradient, light end second. Illustration colour, not UI colour. */
export type MascotGradient = readonly [string, string];

export const MASCOT_GRADIENTS: Record<MausColor, MascotGradient> = {
  green: ["#3FCF5E", "#B8E04A"],
  blue: ["#3F8FF0", "#8FD0FF"],
  purple: ["#7B68FF", "#C2B2FF"],
  pink: ["#EE4FB8", "#FF9FD8"],
  teal: ["#1FB99B", "#86E6D2"],
  orange: ["#FF8A3D", "#FFC46B"],
  red: ["#F2475A", "#FF9C8E"],
  cyan: ["#17B5E3", "#8DE5FF"],
  yellow: ["#F5B82E", "#FFE27A"],
  coral: ["#FF6F55", "#FFB59E"],
  silver: ["#8F99A6", "#D6DBE1"],
  chrome: ["#7F8DA6", "#D9E1EC"],
};

export type HomeItem =
  | { kind: "bot"; key: string; botId: string; name: string; description: string; gradient: MascotGradient }
  | { kind: "preset"; key: string; readyBotId: string; name: string; description: string; gradient: MascotGradient };

/** Starters offered before the person has a bot: each opens the ready-bot review, which makes the bot for real. */
export const HOME_PRESETS: ReadonlyArray<{ readyBotId: string; nameKey: LocaleKey; color: MausColor }> = [
  { readyBotId: "assistant", nameKey: "phoneHome.preset.chiefOfStaff", color: "green" },
  { readyBotId: "research", nameKey: "phoneHome.preset.researchScout", color: "pink" },
  { readyBotId: "inbox", nameKey: "phoneHome.preset.inboxRanger", color: "blue" },
  { readyBotId: "ops", nameKey: "phoneHome.preset.focusCoach", color: "teal" },
];

const SUMMARY_MAX = 90;

/** One line for a bot: its description, else its title, else the first sentence of its instructions. */
export function botSummary(bot: Pick<Bot, "description" | "title" | "soul">): string {
  const own = bot.description?.trim() || bot.title?.trim();
  if (own) return clip(own);
  const first = bot.soul?.trim().split(/(?<=[.!?])\s|\n/)[0]?.replace(/^You are\s+/i, "").trim();
  return first ? clip(first.charAt(0).toUpperCase() + first.slice(1)) : t("phoneHome.botFallback");
}

function clip(text: string): string {
  const line = text.replace(/\s+/g, " ");
  return line.length <= SUMMARY_MAX ? line : `${line.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}

type HomeBot = Pick<Bot, "id" | "name" | "description" | "title" | "soul" | "color" | "hidden" | "defaultBot" | "sidebarHidden">;

/** The carousel: the bots the sidebar lists, or the starters when it lists none. */
export function homeItems(bots: readonly HomeBot[], viewer?: string | null): HomeItem[] {
  const own = bots.filter((bot) => !bot.hidden && !isPlaceId(bot.id) && !hiddenFromSidebar(bot, viewer));
  if (own.length > 0) {
    return own.map((bot) => ({
      kind: "bot", key: `bot:${bot.id}`, botId: bot.id, name: bot.name.trim() || t("phoneHome.unnamed"),
      description: botSummary(bot), gradient: MASCOT_GRADIENTS[bot.color] ?? MASCOT_GRADIENTS.green,
    }));
  }
  return HOME_PRESETS.flatMap(({ readyBotId, nameKey, color }) => {
    const ready = readyBot(readyBotId);
    if (!ready) return [];
    return [{ kind: "preset" as const, key: `preset:${readyBotId}`, readyBotId, name: t(nameKey), description: clip(readyBotCopy(ready).description), gradient: MASCOT_GRADIENTS[color] }];
  });
}

/** The index after a swipe of `dx` pixels on a card `width` wide: a quarter of a card, or a flick, turns the page. */
export function swipeTarget({ index, count, dx, width, velocity }: { index: number; count: number; dx: number; width: number; velocity: number }): number {
  const turn = Math.abs(dx) > width / 4 || Math.abs(velocity) > 0.5;
  const step = turn ? (dx < 0 ? 1 : -1) : 0;
  return Math.min(count - 1, Math.max(0, index + step));
}
