import { useId, type CSSProperties, type ReactNode } from "react";
import { blobPath } from "./blob-path";
import { useBlink } from "./motion";
import type { MascotGradient } from "./home-items";

/** Fine light specks inside a shape, the grain of a riso print. */
function Grain({ id, strength = 0.5 }: { id: string; strength?: number }) {
  return (
    <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" stitchTiles="stitch" result="noise" />
      <feColorMatrix in="noise" type="matrix" values={`0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 ${2.6 * strength} ${-1.25 * strength}`} result="specks" />
      <feComposite in="specks" in2="SourceGraphic" operator="in" result="inside" />
      <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="inside" /></feMerge>
    </filter>
  );
}

/** A glossy, grainy body: a two-stop gradient, a soft highlight up and to the left, a shade down and to the right. */
function GlossyBody({ d, gradient, highlight = [0.32, 0.26], grain = 0.5, angle = 135, shine = 0.55, shade = 0.1 }: { d: string; gradient: MascotGradient; highlight?: [number, number]; grain?: number; angle?: number; shine?: number; shade?: number }) {
  const id = useId().replace(/:/g, "");
  const rad = (angle * Math.PI) / 180;
  return (
    <>
      <defs>
        <linearGradient id={`${id}b`} x1={0.5 - Math.cos(rad) / 2} y1={0.5 - Math.sin(rad) / 2} x2={0.5 + Math.cos(rad) / 2} y2={0.5 + Math.sin(rad) / 2}>
          <stop offset="0" stopColor={gradient[0]} />
          <stop offset="1" stopColor={gradient[1]} />
        </linearGradient>
        <radialGradient id={`${id}h`} cx={highlight[0]} cy={highlight[1]} r="0.55">
          <stop offset="0" stopColor="#fff" stopOpacity={shine} />
          <stop offset="0.55" stopColor="#fff" stopOpacity={shine * 0.22} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}s`} cx="0.72" cy="0.82" r="0.6">
          <stop offset="0" stopColor="#000" stopOpacity={shade} />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
        <Grain id={`${id}g`} strength={grain} />
      </defs>
      <g filter={`url(#${id}g)`}>
        <path d={d} fill={`url(#${id}b)`} />
        <path d={d} fill={`url(#${id}s)`} />
        <path d={d} fill={`url(#${id}h)`} />
      </g>
    </>
  );
}

type EyeKind = "capsule" | "round";

/** White eyes that blink: rounded capsules, or the hero's round ones. */
function Eyes({ kind, at, size, tilt = 0, blink }: { kind: EyeKind; at: ReadonlyArray<readonly [number, number]>; size: number; tilt?: number; blink: boolean }) {
  const shut = useBlink(blink);
  const w = kind === "capsule" ? size * 0.42 : size, h = size;
  return (
    <g className="rv-eyes" data-shut={shut || undefined}>
      {at.map(([x, y], i) => (
        <g key={i} transform={`rotate(${tilt} ${x} ${y})`}>
          <rect x={x - w / 2} y={y - h / 2 + 2} width={w} height={h} rx={w / 2} fill="#000" opacity="0.08" />
          <rect className="rv-eye" x={x - w / 2} y={y - h / 2} width={w} height={h} rx={w / 2} fill="#FFFDF9" />
        </g>
      ))}
    </g>
  );
}

const svgStyle = (shadow: string, extra?: CSSProperties): CSSProperties => ({ filter: `drop-shadow(0 14px 18px ${shadow})`, overflow: "visible", ...extra });

/** The welcome's big orange blob: it bleeds off the top left and looks at you with two round eyes. */
export function HeroBlob({ motion, className }: { motion: boolean; className?: string }) {
  const d = blobPath({ cx: 200, cy: 190, radius: 186, points: 40, waves: [
    { freq: 1, amp: 0.07, phase: 0.3 }, { freq: 2, amp: 0.13, phase: 2.6 }, { freq: 3, amp: 0.06, phase: 1.0 }, { freq: 5, amp: 0.02, phase: 1.3 },
  ] });
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true" style={{ overflow: "visible" }}>
      <GlossyBody d={d} gradient={["#FF7A1F", "#FFCB80"]} highlight={[0.42, 0.36]} grain={0.45} angle={55} shine={0.3} shade={0} />
      <Eyes kind="round" at={[[176, 178], [240, 178]]} size={30} blink={motion} />
    </svg>
  );
}

const FLOWER = blobPath({ cx: 100, cy: 100, radius: 76, points: 64, waves: [{ freq: 4, amp: 0.11, phase: 0.4 }, { freq: 2, amp: 0.03, phase: 1 }] });
const CLOUD = blobPath({ cx: 100, cy: 100, radius: 76, points: 64, waves: [{ freq: 3, amp: 0.1, phase: 2.2 }, { freq: 5, amp: 0.05, phase: 0.3 }, { freq: 1, amp: 0.04, phase: 1 }] });
const CIRCLE = "M100 12a88 88 0 1 1 0 176a88 88 0 1 1 0-176Z";
const SQUIRCLE = blobPath({ cx: 100, cy: 100, radius: 70, points: 64, waves: [{ freq: 4, amp: 0.07, phase: Math.PI / 2 }] });

export type WelcomeShape = "flower" | "circle" | "cloud";
const SHAPES: Record<WelcomeShape, string> = { flower: FLOWER, circle: CIRCLE, cloud: CLOUD };

/** One of the welcome's three friends, with capsule eyes. */
export function WelcomeMascot({ shape, gradient, tilt = 0, motion, style, className }: { shape: WelcomeShape; gradient: MascotGradient; tilt?: number; motion: boolean; style?: CSSProperties; className?: string }) {
  const eyes = shape === "circle" ? [[78, 104], [122, 104]] as const : [[80, 104], [118, 100]] as const;
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden="true" style={svgStyle(`${gradient[0]}55`, style)}>
      <GlossyBody d={SHAPES[shape]} gradient={gradient} angle={shape === "circle" ? 75 : 120} />
      <Eyes kind="capsule" at={eyes} size={48} tilt={tilt} blink={motion} />
    </svg>
  );
}

/** The small teal friend over "Setting up". */
export function TealSquircle({ motion, className }: { motion: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden="true" style={svgStyle("#2EC4A655")}>
      <g transform="rotate(-12 100 100)">
        <GlossyBody d={SQUIRCLE} gradient={["#3BA7E8", "#2ED1A2"]} angle={45} />
        <Eyes kind="round" at={[[88, 98], [112, 98]]} size={9} blink={motion} />
      </g>
    </svg>
  );
}

const FLAME = "M50 160C36 140 34 100 44 64C47 54 56 52 62 61C67 68 71 66 74 57C80 41 88 31 97 28C104 26 108 33 109 41C111 52 118 53 124 45C131 36 141 34 147 40C151 44 151 50 149 56C163 72 169 102 165 130C161 160 142 173 106 173L80 173C66 173 56 169 50 160Z";

/** Home's mascot: a white flame-shaped friend inside its bot's colour, looking out with two eyes of that colour. */
export function FlameMascot({ gradient, motion }: { gradient: MascotGradient; motion: boolean }) {
  const id = useId().replace(/:/g, "");
  const shut = useBlink(motion);
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" className="rv-flame">
      <defs>
        <linearGradient id={`${id}e`} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor={gradient[0]} />
          <stop offset="1" stopColor={gradient[1]} />
        </linearGradient>
        <filter id={`${id}glow`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="5" />
          <feOffset dy="3" />
          <feComponentTransfer><feFuncA type="linear" slope="0.18" /></feComponentTransfer>
          <feMerge><feMergeNode /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <path d={FLAME} fill="#FFFFFF" filter={`url(#${id}glow)`} />
      <g className="rv-eyes" data-shut={shut || undefined}>
        <path className="rv-eye" d="M100 98C110 96 116 108 115 122C114 137 106 144 98 141C90 138 88 126 90 113C91 104 94 99 100 98Z" fill={`url(#${id}e)`} />
        <path className="rv-eye" d="M137 94C146 93 151 104 150 118C149 132 142 139 135 136C128 133 126 122 128 110C129 101 131 95 137 94Z" fill={`url(#${id}e)`} />
      </g>
    </svg>
  );
}

/** A googly eye: white ball, dark pupil, a glint. */
function Googly({ x, y, r, look = [0.25, 0.2] }: { x: number; y: number; r: number; look?: [number, number] }) {
  return (
    <g className="rv-eye">
      <circle cx={x} cy={y} r={r} fill="#fff" />
      <circle cx={x + r * look[0]} cy={y + r * look[1]} r={r * 0.62} fill="#141414" />
      <circle cx={x + r * look[0] - r * 0.22} cy={y + r * look[1] - r * 0.24} r={r * 0.18} fill="#fff" />
    </g>
  );
}

function Critter({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <svg viewBox="0 0 120 120" aria-hidden="true" className={className} style={{ overflow: "visible", ...style }}>{children}</svg>;
}

/** The Setting up crowd: a rainbow, a bunny, a puff flower, a round green guy, a swirl, a bean and a scribble. */
export function CritterCrowd({ motion }: { motion: boolean }) {
  const id = useId().replace(/:/g, "");
  const blink = useBlink(motion);
  const arcs = ["#4D8DFF", "#3CC7F2", "#5BD86A", "#FFD447", "#FF8A3D"];
  return (
    <div className="rv-crowd" data-shut={blink || undefined}>
      <Critter className="rv-c rv-c-wiggle">
        <path d="M8 70C18 50 26 50 32 66C38 82 46 82 52 62C58 42 66 42 72 60C78 78 86 76 94 56" fill="none" stroke="#141414" strokeWidth="9" strokeLinecap="round" />
      </Critter>
      <Critter className="rv-c rv-c-bean">
        <GlossyBody d={blobPath({ cx: 60, cy: 64, radius: 44, waves: [{ freq: 2, amp: 0.18, phase: 0.4 }, { freq: 3, amp: 0.05, phase: 1 }] })} gradient={["#43B83C", "#A5E05A"]} />
        <Googly x={70} y={70} r={8} /><Googly x={88} y={66} r={8} />
      </Critter>
      <Critter className="rv-c rv-c-flower">
        <GlossyBody d={blobPath({ cx: 60, cy: 56, radius: 42, waves: [{ freq: 6, amp: 0.1, phase: 0 }] })} gradient={["#FFB46B", "#F8A5E0"]} angle={90} />
        <path d="M50 92C48 102 52 108 48 116M62 94C64 104 60 110 64 118" stroke="#E96F6F" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M44 52q5 5 10 0M66 52q5 5 10 0" stroke="#3A1F1F" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M54 62q6 6 12 0" stroke="#C93E5A" strokeWidth="3.4" fill="none" strokeLinecap="round" />
      </Critter>
      <Critter className="rv-c rv-c-rainbow">
        {arcs.map((color, i) => (
          <path key={color} d={`M${14 + i * 9} 104A${46 - i * 9} ${46 - i * 9} 0 0 1 ${106 - i * 9} 104`} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" />
        ))}
        <Googly x={48} y={84} r={11} look={[0, 0.25]} /><Googly x={73} y={84} r={11} look={[0, 0.25]} />
      </Critter>
      <Critter className="rv-c rv-c-bunny">
        <defs>
          <linearGradient id={`${id}bun`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3FA0FF" /><stop offset="1" stopColor="#2F6BF0" /></linearGradient>
        </defs>
        <path d="M40 46C30 20 34 2 42 2C52 2 54 24 52 44M64 44C64 20 72 4 80 6C88 8 84 28 74 48" fill={`url(#${id}bun)`} />
        <GlossyBody d={blobPath({ cx: 60, cy: 72, radius: 34, waves: [{ freq: 2, amp: 0.06, phase: 1.2 }] })} gradient={["#43A6FF", "#2C62EA"]} />
        <path d="M44 104l-6 14M74 104l6 14" stroke="#2C62EA" strokeWidth="9" strokeLinecap="round" />
        <path d="M46 58l10 4M82 58l-10 4" stroke="#1A2B6B" strokeWidth="3" strokeLinecap="round" />
        <Googly x={55} y={70} r={7} /><Googly x={72} y={70} r={7} />
        <circle cx="64" cy="82" r="2.6" fill="#F27D9B" />
      </Critter>
      <Critter className="rv-c rv-c-green">
        <path d="M60 18c2-8 8-12 14-10" stroke="#3C8A2E" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M30 70C18 66 12 78 20 84M90 70C102 64 108 76 100 84M46 96l-4 22M60 98v22M74 96l4 22" stroke="#6CBB2E" strokeWidth="6" fill="none" strokeLinecap="round" />
        <GlossyBody d={blobPath({ cx: 60, cy: 60, radius: 38, waves: [{ freq: 3, amp: 0.03, phase: 0 }] })} gradient={["#6FCB33", "#B8E04A"]} angle={60} />
        <Googly x={52} y={56} r={7} look={[0.1, 0.2]} /><Googly x={68} y={56} r={7} look={[0.1, 0.2]} />
        <path d="M55 70q5 4 10 0" stroke="#2D5B16" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      </Critter>
      <Critter className="rv-c rv-c-swirl">
        <defs>
          <linearGradient id={`${id}sw`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FFC23D" /><stop offset="0.6" stopColor="#FF6A3D" /><stop offset="1" stopColor="#F2387A" /></linearGradient>
        </defs>
        <path d="M60 38C78 38 86 54 78 66C70 78 50 74 50 60C50 50 62 48 66 56M40 26C60 6 98 18 100 52C102 84 70 104 46 96" fill="none" stroke={`url(#${id}sw)`} strokeWidth="18" strokeLinecap="round" />
        <Googly x={40} y={96} r={8} /><Googly x={56} y={100} r={8} />
      </Critter>
      <Critter className="rv-c rv-c-tube">
        <defs>
          <linearGradient id={`${id}tb`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#5C6BFF" /><stop offset="0.5" stopColor="#B05CFF" /><stop offset="1" stopColor="#FF5CB6" /></linearGradient>
        </defs>
        <path d="M20 60C20 30 58 20 80 34C98 46 96 74 82 84" fill="none" stroke={`url(#${id}tb)`} strokeWidth="24" strokeLinecap="round" />
        <Googly x={40} y={40} r={7} /><Googly x={56} y={36} r={7} />
      </Critter>
    </div>
  );
}

/** Home's tiny companions at the edges: soft, slightly blurred blobs with faces. */
export function EdgeCritters() {
  return (
    <div className="rv-edge" aria-hidden="true">
      <Critter className="rv-e rv-e-yellow">
        <GlossyBody d={blobPath({ cx: 60, cy: 60, radius: 40, waves: [{ freq: 5, amp: 0.12, phase: 0.3 }] })} gradient={["#FFC21F", "#FFE36A"]} />
        <circle cx="52" cy="56" r="4" fill="#7A5200" opacity="0.7" /><circle cx="68" cy="56" r="4" fill="#7A5200" opacity="0.7" />
      </Critter>
      <Critter className="rv-e rv-e-blue">
        <GlossyBody d={blobPath({ cx: 60, cy: 60, radius: 38, waves: [{ freq: 3, amp: 0.12, phase: 1.1 }] })} gradient={["#5FB8FF", "#FF7FC8"]} angle={20} />
        <Googly x={50} y={54} r={8} /><Googly x={68} y={54} r={8} />
      </Critter>
      <Critter className="rv-e rv-e-orange">
        <GlossyBody d={blobPath({ cx: 60, cy: 60, radius: 40, waves: [{ freq: 6, amp: 0.1, phase: 0 }] })} gradient={["#FF6A3D", "#FFC14D"]} angle={300} />
        <circle cx="52" cy="58" r="3.6" fill="#3A1A0A" /><circle cx="70" cy="58" r="3.6" fill="#3A1A0A" />
        <path d="M54 70q7 -4 14 0" stroke="#3A1A0A" strokeWidth="3" fill="none" strokeLinecap="round" />
      </Critter>
      <Critter className="rv-e rv-e-pink">
        <GlossyBody d={blobPath({ cx: 60, cy: 60, radius: 38, waves: [{ freq: 4, amp: 0.08, phase: 0.8 }] })} gradient={["#FF5E8A", "#FFA0B4"]} angle={45} />
        <circle cx="50" cy="56" r="3.6" fill="#4A0F1E" /><circle cx="68" cy="56" r="3.6" fill="#4A0F1E" />
        <path d="M52 72q7 -6 14 0" stroke="#4A0F1E" strokeWidth="3" fill="none" strokeLinecap="round" />
      </Critter>
      <span className="rv-dot rv-dot-green" /><span className="rv-dot rv-dot-green-s" /><span className="rv-dot rv-dot-black" />
      <span className="rv-dot rv-dot-black-s" /><span className="rv-dot rv-dot-orange" /><span className="rv-dot rv-dot-blue" />
      <span className="rv-dot rv-dot-black-r" /><span className="rv-dot rv-dot-green-l" />
    </div>
  );
}

/** Faint white strokes drawn across the background. */
export function Scribbles({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={className}>
      <path d="M-30 340C60 250 220 250 230 330C240 420 60 520 40 470C20 420 210 300 330 300C430 300 440 420 360 520C300 600 320 660 420 640"
        fill="none" stroke="#fff" strokeOpacity="0.8" strokeWidth="26" strokeLinecap="round" />
    </svg>
  );
}

/** Rings of coloured dots turning at their own speeds: the Setting up spinner. */
export function DotSpinner() {
  const ring = (count: number, r: number, colors: readonly string[], size: number) => Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2;
    return <circle key={i} cx={50 + r * Math.cos(a)} cy={50 + r * Math.sin(a)} r={size} fill={colors[i % colors.length]} />;
  });
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className="rv-spinner">
      <g className="rv-ring rv-ring-1">{ring(18, 44, ["#141414", "#141414", "#9C9C9C"], 2.6)}</g>
      <g className="rv-ring rv-ring-2">{ring(14, 32, ["#4CD964", "#8EDB4A", "#C9DE44", "#F6C342", "#FF9A3D", "#FF7A3D", "#6BD3A0"], 4.2)}</g>
      <g className="rv-ring rv-ring-3">{ring(8, 18, ["#B8E04A", "#4CD964", "#FFB347", "#2EC4A6"], 4.6)}</g>
      <circle cx="50" cy="50" r="5" fill="#C9DE44" />
    </svg>
  );
}
