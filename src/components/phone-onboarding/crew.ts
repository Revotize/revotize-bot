import type { MausColor } from "@/lib/mascot";

/** The five crew members. Each has its own body, eyes, mouth and accessory. */
export const CREW_KINDS = ["pip", "dot", "mo", "kip", "zu"] as const;
export type CrewKind = (typeof CREW_KINDS)[number];

/** Shade, body and light of a mascot's body. Illustration colour, not UI colour. */
export type MascotTint = readonly [shade: string, body: string, light: string];

export const MASCOT_TINTS: Record<MausColor, MascotTint> = {
  purple: ["#3F25D6", "#7A63FF", "#DCD4FF"],
  blue: ["#3E62D4", "#89A8FF", "#D9E2FF"],
  cyan: ["#22809F", "#71C6E2", "#CDECF6"],
  teal: ["#1F7F78", "#67C9BE", "#CBEFEA"],
  green: ["#2A8F65", "#7BD6AA", "#D2F1E1"],
  yellow: ["#B9850F", "#FFD465", "#FFF1C6"],
  orange: ["#C2652C", "#F4A57F", "#FFE0CE"],
  coral: ["#C9553A", "#FF9C82", "#FFDCD1"],
  red: ["#B8403B", "#F2877F", "#FBD7D2"],
  pink: ["#B8467A", "#F291BA", "#FCDAE8"],
  silver: ["#6F7988", "#B9C1CC", "#E9EDF1"],
  chrome: ["#606D84", "#AEB9CB", "#E5EAF2"],
};

/** The welcome crew, in lineup order, each in its own colour. */
export const CREW_LOOK: Record<CrewKind, MausColor> = { dot: "green", kip: "coral", pip: "purple", mo: "yellow", zu: "blue" };
export const LINEUP: readonly CrewKind[] = ["dot", "kip", "pip", "mo", "zu"];

/** Crew members for cards in a row: each key keeps its own member, unless it would match the card before it. */
export function crewInRow(keys: readonly string[]): CrewKind[] {
  const row: CrewKind[] = [];
  for (const key of keys) {
    const own = crewFor(key);
    row.push(own === row.at(-1) ? CREW_KINDS[(CREW_KINDS.indexOf(own) + 1) % CREW_KINDS.length]! : own);
  }
  return row;
}

/** The same crew member for the same key, every time. */
export function crewFor(key: string): CrewKind {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return CREW_KINDS[hash % CREW_KINDS.length]!;
}
