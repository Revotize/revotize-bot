import { useId, type CSSProperties, type ReactNode } from "react";
import { useBlink } from "./motion";
import type { CrewKind, MascotTint } from "./crew";

export type Mood = "idle" | "happy" | "sleepy" | "curious";

const INK = "#241B2F";
const EYE_WHITE = "#FFFDF8";
const VISOR_GLOW = "#C9FFF2";
const CLIP = "#5B3DF5";
const LEAF: readonly [string, string] = ["#2F8F5B", "#7CCF8E"];

/** A rectangle with its own radius at each corner: top-left, top-right, bottom-right, bottom-left. */
function roundedRect(x: number, y: number, w: number, h: number, [tl, tr, br, bl]: readonly [number, number, number, number]): string {
  return `M${x + tl} ${y}H${x + w - tr}Q${x + w} ${y} ${x + w} ${y + tr}V${y + h - br}Q${x + w} ${y + h} ${x + w - br} ${y + h}H${x + bl}Q${x} ${y + h} ${x} ${y + h - bl}V${y + tl}Q${x} ${y} ${x + tl} ${y}Z`;
}

interface Build {
  body: string;
  /** Where the arms hang from: left x, right x, shoulder y, arm length. */
  arms: readonly [number, number, number, number];
  feet: readonly [number, number];
  floor: number;
  width: number;
}

const BUILD: Record<CrewKind, Build> = {
  pip: { body: roundedRect(32, 38, 56, 96, [28, 28, 26, 26]), arms: [30, 90, 88, 24], feet: [48, 72], floor: 146, width: 56 },
  dot: { body: roundedRect(18, 64, 84, 70, [34, 38, 28, 30]), arms: [16, 104, 96, 18], feet: [42, 78], floor: 146, width: 84 },
  mo: { body: roundedRect(26, 54, 68, 80, [22, 22, 24, 24]), arms: [24, 96, 96, 22], feet: [46, 74], floor: 146, width: 68 },
  kip: { body: roundedRect(30, 48, 62, 86, [31, 24, 28, 33]), arms: [28, 94, 92, 22], feet: [48, 74], floor: 146, width: 62 },
  zu: { body: roundedRect(32, 70, 56, 64, [20, 20, 22, 22]), arms: [30, 90, 102, 18], feet: [48, 72], floor: 146, width: 56 },
};

/** Fine light specks inside a shape. */
function Grain({ id }: { id: string }) {
  return (
    <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="1.4" numOctaves="2" seed="11" stitchTiles="stitch" result="noise" />
      <feColorMatrix in="noise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.7 -0.36" result="specks" />
      <feComposite in="specks" in2="SourceGraphic" operator="in" result="inside" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inside" /></feMerge>
    </filter>
  );
}

/** The body's finish: lit from the upper right, a hard window glint, a rim of light along the lower left edge. */
function Body({ d, tint, id }: { d: string; tint: MascotTint; id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}b`} x1="0.9" y1="0" x2="0.1" y2="1">
          <stop offset="0" stopColor={tint[2]} />
          <stop offset="0.5" stopColor={tint[1]} />
          <stop offset="1" stopColor={tint[1]} />
        </linearGradient>
        <radialGradient id={`${id}s`} cx="0.15" cy="1" r="0.75">
          <stop offset="0" stopColor={tint[0]} stopOpacity="0.5" />
          <stop offset="1" stopColor={tint[0]} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}r`} x1="0" y1="1" x2="0.7" y2="0.3">
          <stop offset="0" stopColor="#fff" stopOpacity="0.85" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.15" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}c`}><path d={d} /></clipPath>
        <Grain id={`${id}g`} />
      </defs>
      <g filter={`url(#${id}g)`}>
        <path d={d} fill={`url(#${id}b)`} />
        <path d={d} fill={`url(#${id}s)`} />
      </g>
      <path d={d} fill="none" stroke={`url(#${id}r)`} strokeWidth="5" clipPath={`url(#${id}c)`} />
      <path d={d} fill="none" stroke={tint[0]} strokeOpacity="0.28" strokeWidth="1.4" />
    </>
  );
}

function Glint({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <g opacity="0.9">
      <rect x={x} y={y} width="5" height={h} rx="2.5" fill="#fff" transform={`rotate(18 ${x} ${y})`} />
      <rect x={x - 7} y={y + 2} width="3" height={h * 0.45} rx="1.5" fill="#fff" opacity="0.7" transform={`rotate(18 ${x} ${y})`} />
    </g>
  );
}

const arc = (x: number, y: number, w: number, lift: number) => `M${x - w / 2} ${y}q${w / 2} ${-lift} ${w} 0`;

/** Two ink dots or arcs: kip's and zu's eyes. `wink` keeps one eye shut. */
function DotEyes({ at, mood, look, wink }: { at: readonly [number, number][]; mood: Mood; look: readonly [number, number]; wink?: boolean }) {
  return (
    <>
      {at.map(([x, y], i) => {
        const shut = mood === "happy" || (wink && i === 1 && mood !== "curious");
        if (shut) return <path key={i} d={arc(x, y + 1, 10, 8)} stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />;
        if (mood === "sleepy") return <path key={i} d={`M${x - 5} ${y + 1}q5 3 10 0`} stroke={INK} strokeWidth="3" fill="none" strokeLinecap="round" />;
        return (
          <g key={i} className="rv-eye">
            <ellipse cx={x + look[0] * 2} cy={y + look[1] * 2} rx="4.4" ry="5" fill={INK} />
            <circle cx={x + look[0] * 2 + 1.4} cy={y + look[1] * 2 - 1.8} r="1.4" fill="#fff" />
          </g>
        );
      })}
    </>
  );
}

/** White eyes with ink pupils; `lid` draws mo's heavy lids in the body's shade. */
function RoundEyes({ at, r, mood, look, lid }: { at: readonly [number, number][]; r: number; mood: Mood; look: readonly [number, number]; lid?: string }) {
  return (
    <>
      {at.map(([x, y], i) => {
        if (mood === "happy") return <path key={i} d={arc(x, y + 2, r * 1.6, r * 1.1)} stroke={INK} strokeWidth="3.2" fill="none" strokeLinecap="round" />;
        const lidDrop = mood === "sleepy" ? 0.25 : lid ? -0.15 : null;
        return (
          <g key={i} className="rv-eye">
            <circle cx={x} cy={y} r={r} fill={EYE_WHITE} />
            <circle cx={x + look[0] * r * 0.38} cy={y + look[1] * r * 0.38 + (lid ? r * 0.18 : 0)} r={r * 0.52} fill={INK} />
            <circle cx={x + look[0] * r * 0.38 + r * 0.2} cy={y + look[1] * r * 0.38 - r * 0.16} r={r * 0.16} fill="#fff" />
            {lidDrop !== null && <path d={`M${x - r - 1} ${y + r * lidDrop}A${r + 1} ${r + 1} 0 0 1 ${x + r + 1} ${y + r * lidDrop}Z`} fill={lid ?? INK} />}
          </g>
        );
      })}
    </>
  );
}

function Face({ kind, mood, look, tint }: { kind: CrewKind; mood: Mood; look: readonly [number, number]; tint: MascotTint }) {
  const happy = mood === "happy";
  switch (kind) {
    case "pip":
      return (
        <>
          <rect x="38" y="62" width="44" height="22" rx="11" fill={INK} />
          <rect x="41" y="64" width="20" height="5" rx="2.5" fill="#fff" opacity="0.16" />
          <g className="rv-eye">
            {[50, 70].map((x) => happy
              ? <path key={x} d={arc(x, 76, 9, 7)} stroke={VISOR_GLOW} strokeWidth="3" fill="none" strokeLinecap="round" />
              : <rect key={x} x={x - 3 + look[0] * 3} y={(mood === "sleepy" ? 72 : 68) + look[1] * 2} width="6" height={mood === "sleepy" ? 3.5 : 11} rx="3" fill={VISOR_GLOW} />)}
          </g>
          <path d={happy ? "M52 96q8 9 16 0Z" : "M54 97q6 4 12 0"} stroke={INK} strokeWidth="2.6" fill={happy ? INK : "none"} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "dot":
      return (
        <>
          {happy
            ? <path d={arc(60, 96, 24, 15)} stroke={INK} strokeWidth="3.6" fill="none" strokeLinecap="round" />
            : (
              <g className="rv-eye">
                <circle cx="60" cy="93" r="15" fill={EYE_WHITE} />
                <circle cx={60 + look[0] * 5} cy={95 + look[1] * 5} r="7.5" fill={INK} />
                <circle cx={63 + look[0] * 5} cy={91 + look[1] * 5} r="2.4" fill="#fff" />
                {mood === "sleepy" && <path d="M44 94A16 16 0 0 1 76 94Z" fill={tint[0]} />}
              </g>
            )}
          {happy ? <path d="M53 117q7 8 14 0Z" fill={INK} /> : <ellipse cx="60" cy="119" rx="3.4" ry={mood === "curious" ? 4.6 : 3.6} fill={INK} />}
        </>
      );
    case "mo":
      return (
        <>
          <RoundEyes at={[[47, 88], [73, 88]]} r={8.5} mood={mood} look={look} lid={mood === "curious" ? undefined : tint[0]} />
          <path d={happy ? "M52 106q8 9 16 0" : "M52 107q4 4 8 0q4 4 8 0"} stroke={INK} strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "kip":
      return (
        <>
          <ellipse cx="42" cy="96" rx="6" ry="3.6" fill="#FF6F8E" opacity="0.35" />
          <ellipse cx="80" cy="96" rx="6" ry="3.6" fill="#FF6F8E" opacity="0.35" />
          <DotEyes at={[[49, 84], [72, 84]]} mood={mood} look={look} />
          <path d={happy ? "M50 97q11 13 22 0Z" : "M52 98q9 8 18 0"} stroke={INK} strokeWidth="2.8" fill={happy ? INK : "none"} strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
    case "zu":
      return (
        <>
          <DotEyes at={[[49, 96], [71, 96]]} mood={mood} look={look} wink />
          <path d={happy ? "M53 109q7 8 14 0" : "M54 110q3 3 6 0q3 3 6 0"} stroke={INK} strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </>
      );
  }
}

function Accessory({ kind, tint, id }: { kind: CrewKind; tint: MascotTint; id: string }) {
  switch (kind) {
    case "pip":
      return (
        <g className="rv-acc">
          <defs>
            <radialGradient id={`${id}tip`}><stop offset="0" stopColor="#FFF6B8" /><stop offset="0.45" stopColor="#FFE066" /><stop offset="1" stopColor="#FFE066" stopOpacity="0" /></radialGradient>
          </defs>
          <path d="M60 39C60 30 57 24 60 17" stroke={tint[0]} strokeWidth="3" fill="none" strokeLinecap="round" />
          <circle className="rv-tip" cx="60" cy="13" r="11" fill={`url(#${id}tip)`} />
          <circle cx="60" cy="13" r="4.6" fill="#FFE066" stroke="#E0A800" strokeWidth="1" />
        </g>
      );
    case "dot":
      return (
        <g className="rv-acc">
          <path d="M60 65C60 58 61 53 64 49" stroke={LEAF[0]} strokeWidth="3" fill="none" strokeLinecap="round" />
          <path d="M63 50C66 38 78 34 88 38C84 48 74 54 63 50Z" fill={LEAF[1]} stroke={LEAF[0]} strokeWidth="1.6" />
          <path d="M66 48C72 44 78 41 84 40" stroke={LEAF[0]} strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </g>
      );
    case "mo":
      return (
        <g className="rv-acc">
          <rect x="28" y="44" width="16" height="22" rx="7" fill={tint[1]} stroke={tint[0]} strokeOpacity="0.35" transform="rotate(-14 36 55)" />
          <rect x="76" y="44" width="16" height="22" rx="7" fill={tint[1]} stroke={tint[0]} strokeOpacity="0.35" transform="rotate(14 84 55)" />
          <rect x="32" y="49" width="8" height="12" rx="4" fill={tint[2]} transform="rotate(-14 36 55)" />
          <rect x="80" y="49" width="8" height="12" rx="4" fill={tint[2]} transform="rotate(14 84 55)" />
        </g>
      );
    case "kip":
      return (
        <g className="rv-acc">
          <path d="M58 49C54 41 60 34 67 38" stroke={tint[0]} strokeWidth="3" fill="none" strokeLinecap="round" />
          <g transform="rotate(-30 76 56)">
            <rect x="65" y="52" width="22" height="8" rx="4" fill={CLIP} />
            <rect x="68" y="53.5" width="9" height="2.4" rx="1.2" fill="#fff" opacity="0.5" />
          </g>
        </g>
      );
    case "zu":
      return (
        <g className="rv-acc">
          <path d="M47 71L40 52M73 71L80 52" stroke={tint[0]} strokeWidth="3" strokeLinecap="round" />
          <circle className="rv-tip" cx="40" cy="50" r="5" fill="#FF9C82" stroke={INK} strokeOpacity="0.2" />
          <circle className="rv-tip" cx="80" cy="50" r="5" fill="#7BD6AA" stroke={INK} strokeOpacity="0.2" />
        </g>
      );
  }
}

export interface MascotProps {
  kind: CrewKind;
  tint: MascotTint;
  mood?: Mood;
  /** Where the eyes look, each axis -1 to 1. */
  look?: readonly [number, number];
  blink?: boolean;
  wave?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** One of the crew: a rounded body on stubby feet, tiny arms, a face and one accessory. */
export function Mascot({ kind, tint, mood = "idle", look = [0, 0], blink = false, wave = false, className, style }: MascotProps) {
  const id = useId().replace(/:/g, "");
  const shut = useBlink(blink && mood !== "happy");
  const build = BUILD[kind];
  const [left, right, shoulder, length] = build.arms;
  const curious = mood === "curious" ? look : mood === "sleepy" ? [0, 0.3] as const : look;
  return (
    <svg viewBox="0 0 120 150" aria-hidden="true" className={className} data-wave={wave || undefined} style={{ overflow: "visible", ...style }}>
      <ellipse cx="60" cy={build.floor + 1} rx={build.width / 2 + 6} ry="4.5" fill={INK} opacity="0.13" />
      <g className="rv-limbs">
        {build.feet.map((x) => <rect key={x} x={x - 8} y={build.floor - 16} width="16" height="16" rx="7" fill={tint[0]} />)}
        <g transform={`rotate(14 ${left} ${shoulder})`}><rect className="rv-arm rv-arm-l" x={left - 6} y={shoulder} width="12" height={length} rx="6" fill={tint[0]} /></g>
        <g transform={`rotate(-14 ${right} ${shoulder})`}><rect className="rv-arm rv-arm-r" x={right - 6} y={shoulder} width="12" height={length} rx="6" fill={tint[0]} /></g>
      </g>
      <Accessory kind={kind} tint={tint} id={id} />
      <g className="rv-body"><Body d={build.body} tint={tint} id={id} /></g>
      <Glint x={kind === "dot" ? 88 : 76} y={kind === "dot" ? 72 : kind === "zu" ? 76 : 50} h={kind === "zu" ? 10 : 14} />
      <g className="rv-face" data-shut={shut || undefined}><Face kind={kind} mood={mood} look={curious} tint={tint} /></g>
    </svg>
  );
}

/** A four-point sparkle. */
export function Sparkle({ className, style, color = INK }: { className?: string; style?: CSSProperties; color?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={className} style={style}>
      <path d="M10 0C11 6 14 9 20 10C14 11 11 14 10 20C9 14 6 11 0 10C6 9 9 6 10 0Z" fill={color} />
    </svg>
  );
}

/** Rings of signal, the way an antenna draws them. */
export function Signal({ className, style }: { className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 60 30" aria-hidden="true" className={className} style={style}>
      {[10, 19, 28].map((r, i) => <path key={r} className={`rv-ring rv-ring-${i}`} d={`M${30 - r} 30A${r} ${r} 0 0 1 ${30 + r} 30`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />)}
    </svg>
  );
}

export function Motifs({ children }: { children?: ReactNode }) {
  return <div className="rv-motifs" aria-hidden="true">{children}</div>;
}
