import { useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, ChevronRight, MessagesSquare } from "lucide-react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { stoppedAtBotLimit } from "@/lib/bot-limit";
import { closePhoneHome } from "@/lib/phone-home";
import { useShowThreads } from "@/lib/thread-preferences";
import { useViewerEmail } from "@/lib/default-bot";
import { openBot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { NewBotDialog } from "@/components/lazy-screens";
import { Mascot, Sparkle } from "./art";
import { homeItems, swipeTarget, type HomeItem } from "./home-items";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

const PIPS_MAX = 9;
const EDGE_PULL = 0.3;
const HEADINGS = {
  first: ["phoneHome.heading.first", "phoneHome.sub.first"],
  one: ["phoneHome.heading.one", "phoneHome.sub.one"],
  many: ["phoneHome.heading.many", "phoneHome.sub.many"],
} as const;

/** Where a card sits in the deck: the top card follows the finger, the next two peek out behind it and close in as it
 * leaves, a card already passed waits off to the left. */
function cardStyle(depth: number, dx: number): CSSProperties {
  const p = Math.min(1, Math.abs(dx) / 260);
  if (depth < 0) return { transform: "translate(-128%, 24px) rotate(-14deg)", opacity: 0 };
  if (depth === 0) return { transform: `translate(${dx}px, ${Math.abs(dx) * 0.05}px) rotate(${dx / 18}deg)` };
  if (depth === 1) return { transform: `translateY(${18 * (1 - p)}px) scale(${0.95 + 0.05 * p}) rotate(${4 * (1 - p)}deg)` };
  if (depth === 2) return { transform: `translateY(${34 - 16 * p}px) scale(${0.9 + 0.05 * p}) rotate(${-5 + 9 * p}deg)` };
  return { transform: "translateY(34px) scale(0.9) rotate(-5deg)", opacity: 0 };
}

function DeckCard({ item, depth, dx, n, total, pressed, motion, drag }: {
  item: HomeItem; depth: number; dx: number; n: number; total: number; pressed: boolean; motion: boolean;
  drag: Pick<HTMLAttributes<HTMLElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">;
}) {
  const top = depth === 0;
  return (
    <article
      className="rv-card"
      data-phone-home-item={item.kind === "bot" ? item.botId : item.readyBotId}
      data-active={top || undefined}
      aria-hidden={!top}
      style={{ ...cardStyle(depth, dx), zIndex: 10 - depth }}
      {...(top ? drag : {})}
    >
      <div className="rv-card-art" style={{ "--rv-tint": item.tint[2], "--rv-tint-deep": item.tint[0] } as CSSProperties}>
        <span className="rv-card-no">{t("phoneHome.position", { n, total })}</span>
        <Sparkle className="rv-card-spark" color={item.tint[0]} />
        <Mascot kind={item.crew} tint={item.tint} mood={top && pressed ? "happy" : "idle"} blink={motion && top} wave={top} className="rv-card-mascot" />
      </div>
      <div className="rv-card-body">
        <span className="rv-role">{item.role}</span>
        <h2 className="rv-display rv-name">{item.name}</h2>
        <p className="rv-desc">{item.description}</p>
        {item.skills.length > 0 && (
          <ul className="rv-skills" aria-label={t("phoneHome.skills")}>
            {item.skills.map((skill) => <li key={skill}>{skill}</li>)}
          </ul>
        )}
      </div>
    </article>
  );
}

/** The phone's Home: the person's bots as a deck of cards to start a chat with; or starters while they have none. */
export function PhoneHome({ onChats }: { onChats: () => void }) {
  const { bots, botLimit, instances } = useStoreSelector((s) => ({ bots: s.bots, botLimit: s.config?.botLimit, instances: s.instances }), sameFields);
  const dispatch = useStoreDispatch();
  const showThreads = useShowThreads();
  const motion = useMotionAllowed();
  const viewer = useViewerEmail();
  const items = useMemo(() => {
    const engines = new Map(instances.map((instance) => [instance.instanceId, instance.displayName]));
    return homeItems(bots, viewer, (id) => engines.get(id));
  }, [bots, viewer, instances]);
  const [index, setIndex] = useState(0);
  const [dx, setDx] = useState(0);
  const [pressed, setPressed] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const deck = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; at: number } | null>(null);
  const at = Math.max(0, Math.min(index, items.length - 1));
  const current = items[at];
  const presets = items[0]?.kind === "preset";
  const last = items.length - 1;

  const go = (next: number) => { setIndex(Math.min(last, Math.max(0, next))); setDx(0); };
  const pointerDown = (event: PointerEvent<HTMLElement>) => {
    if (!event.isPrimary) return;
    drag.current = { x: event.clientX, at: performance.now() };
    setPressed(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    const raw = event.clientX - drag.current.x;
    const pastEdge = (at === 0 && raw > 0) || (at === last && raw < 0);
    setDx(pastEdge ? raw * EDGE_PULL : raw);
  };
  const pointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = drag.current;
    drag.current = null;
    setPressed(false);
    if (!start) return;
    const moved = event.clientX - start.x;
    const velocity = moved / Math.max(1, performance.now() - start.at);
    go(swipeTarget({ index: at, count: items.length, dx: moved, width: deck.current?.clientWidth || 1, velocity }));
  };
  const cancel = () => { drag.current = null; setPressed(false); setDx(0); };
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    go(to);
  };

  const startChat = (item: HomeItem | undefined) => {
    if (!item) return;
    if (item.kind === "bot") {
      const bot = bots.find((each) => each.id === item.botId);
      if (!bot) return;
      closePhoneHome();
      openBot(dispatch, bot, showThreads);
      return;
    }
    if (stoppedAtBotLimit({ bots, config: { botLimit } })) return;
    if (window.ogb?.remoteClient?.active) { closePhoneHome(); dispatch({ type: "newBot" }); return; }
    setAdding(item.readyBotId);
  };
  const createOwn = () => { closePhoneHome(); dispatch({ type: "newBot" }); };
  const toChats = () => { closePhoneHome(); onChats(); };
  const [heading, sub] = HEADINGS[presets ? "first" : items.length > 1 ? "many" : "one"];

  return (
    <div data-phone-home data-skin="daylight" className="rv-onb rv-layer rv-home" data-motion={motion ? "full" : "still"} role="region" aria-label={t("phoneHome.label")}>
      <div className="rv-grid" aria-hidden="true" />
      <header className="rv-topbar">
        <span className="rv-brand"><span className="rv-brand-mark" aria-hidden="true" />{productName()}</span>
        <button type="button" data-phone-home-chats className="rv-square" aria-label={t("phoneHome.chats")} onClick={toChats}>
          <MessagesSquare size={19} aria-hidden="true" />
        </button>
      </header>
      <div className="rv-home-head">
        <h1 className="rv-display rv-display-md">{t(heading)}</h1>
        <p className="rv-sub rv-sub-sm mt-1">{t(sub)}</p>
      </div>
      <div
        ref={deck}
        data-phone-home-track
        className="rv-deck"
        data-dragging={dx !== 0 || undefined}
        role="group"
        aria-roledescription={t("phoneHome.deck")}
        aria-label={t("phoneHome.pick")}
        tabIndex={0}
        onKeyDown={keys}
      >
        {items.map((item, i) => {
          const depth = i - at;
          if (depth < -1 || depth > 3) return null;
          return (
            <DeckCard key={item.key} item={item} depth={depth} dx={dx} n={i + 1} total={items.length} pressed={pressed} motion={motion}
              drag={{ onPointerDown: pointerDown, onPointerMove: pointerMove, onPointerUp: pointerUp, onPointerCancel: cancel }} />
          );
        })}
      </div>
      <p className="sr-only" aria-live="polite">{current ? t("phoneHome.current", { name: current.name, n: at + 1, total: items.length }) : ""}</p>
      {items.length > 1 && (
        <div className="rv-nav">
          <button type="button" className="rv-square rv-square-sm" data-phone-home-prev aria-label={t("phoneHome.prev")} disabled={at === 0} onClick={() => go(at - 1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          {items.length <= PIPS_MAX ? (
            <div className="rv-pips" role="group" aria-label={t("phoneHome.pick")}>
              {items.map((item, i) => (
                <button key={item.key} type="button" data-phone-home-dot={i} aria-current={i === at} aria-label={item.name} onClick={() => go(i)}><span /></button>
              ))}
            </div>
          ) : <span className="rv-count">{t("phoneHome.position", { n: at + 1, total: items.length })}</span>}
          <button type="button" className="rv-square rv-square-sm" data-phone-home-next aria-label={t("phoneHome.next")} disabled={at === last} onClick={() => go(at + 1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      <div className="rv-actions">
        <button type="button" data-phone-home-create className="rv-btn rv-btn-secondary" onClick={createOwn}>{t("phoneHome.createOwn")}</button>
        <button type="button" data-phone-home-start className="rv-btn rv-btn-primary" onClick={() => startChat(current)}>{t("phoneHome.startChat")}</button>
      </div>
      {adding && <NewBotDialog readyBotId={adding} onClose={() => setAdding(null)} onCreated={(bot) => { setAdding(null); closePhoneHome(); openBot(dispatch, bot, showThreads); }} />}
    </div>
  );
}
