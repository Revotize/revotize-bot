import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { MessagesSquare } from "lucide-react";
import { t } from "@/lib/i18n";
import { stoppedAtBotLimit } from "@/lib/bot-limit";
import { closePhoneHome } from "@/lib/phone-home";
import { useShowThreads } from "@/lib/thread-preferences";
import { useViewerEmail } from "@/lib/default-bot";
import { openBot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { NewBotDialog } from "@/components/lazy-screens";
import { EdgeCritters, FlameMascot, Scribbles } from "./art";
import { homeItems, swipeTarget, type HomeItem } from "./home-items";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

const DOTS_MAX = 9;

/** The phone's Home: the person's bots, one at a time, to start a chat with; or starters while they have none. */
export function PhoneHome({ onChats }: { onChats: () => void }) {
  const { bots, botLimit } = useStoreSelector((s) => ({ bots: s.bots, botLimit: s.config?.botLimit }), sameFields);
  const dispatch = useStoreDispatch();
  const showThreads = useShowThreads();
  const motion = useMotionAllowed();
  const viewer = useViewerEmail();
  const items = useMemo(() => homeItems(bots, viewer), [bots, viewer]);
  const [index, setIndex] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number; at: number } | null>(null);
  const current = items[Math.min(index, items.length - 1)];
  const presets = items[0]?.kind === "preset";

  const go = (next: number) => {
    const el = track.current;
    const target = Math.min(items.length - 1, Math.max(0, next));
    setIndex(target);
    el?.scrollTo({ left: target * el.clientWidth, behavior: motion ? "smooth" : "auto" });
  };
  const onScroll = () => {
    const el = track.current;
    if (!el || drag.current || el.clientWidth === 0) return;
    const at = Math.round(el.scrollLeft / el.clientWidth);
    if (at !== index) setIndex(Math.min(items.length - 1, Math.max(0, at)));
  };
  const pointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" || !track.current) return;
    drag.current = { x: event.clientX, left: track.current.scrollLeft, at: performance.now() };
    track.current.style.scrollSnapType = "none";
    track.current.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || !track.current) return;
    track.current.scrollLeft = drag.current.left - (event.clientX - drag.current.x);
  };
  const pointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current, el = track.current;
    if (!start || !el) return;
    drag.current = null;
    const dx = event.clientX - start.x;
    const velocity = dx / Math.max(1, performance.now() - start.at);
    el.style.scrollSnapType = "";
    go(swipeTarget({ index, count: items.length, dx, width: el.clientWidth, velocity }));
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

  return (
    <div data-phone-home data-skin="daylight" className="rv-onb rv-layer" data-motion={motion ? "full" : "still"} role="region" aria-label={t("phoneHome.label")}>
      <Scribbles className="rv-home-scribble" />
      <div className="rv-halftone" />
      <EdgeCritters />
      <button type="button" data-phone-home-chats className="rv-round absolute right-4 top-[calc(env(safe-area-inset-top)+14px)] z-10" aria-label={t("phoneHome.chats")} onClick={toChats}>
        <MessagesSquare size={19} aria-hidden="true" />
      </button>
      <div className="rv-tag">{t(presets ? "phoneHome.tag.first" : items.length > 1 ? "phoneHome.tag.many" : "phoneHome.tag.one")}</div>
      <div className="relative flex flex-1 flex-col items-center pt-[max(132px,17dvh)]">
        <p className="rv-wordmark" aria-hidden="true">{t("phoneHome.wordmark")}</p>
        <div
          ref={track}
          data-phone-home-track
          className="rv-track mt-[1dvh] w-full"
          onScroll={onScroll}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          aria-roledescription={t("phoneHome.carousel")}
        >
          {items.map((item, i) => (
            <section key={item.key} className="rv-slide" aria-hidden={i !== index} data-phone-home-item={item.kind === "bot" ? item.botId : item.readyBotId} data-active={i === index || undefined}>
              <div className="rv-orb-wrap" style={{ scale: i === index ? "1" : "0.84", opacity: i === index ? 1 : 0.35 }}>
                <div className={`rv-orb ${i === index ? "rv-breathe" : ""}`} style={{
                  background: `radial-gradient(120% 120% at 25% 15%, ${item.gradient[0]} 0%, ${item.gradient[0]} 30%, ${item.gradient[1]} 100%)`,
                  "--rv-orb-shadow": `${item.gradient[0]}55`,
                } as CSSProperties}>
                  <FlameMascot gradient={item.gradient} motion={motion && i === index} />
                </div>
              </div>
              <h2 className="rv-name mt-[4.2dvh] px-6">{item.name}</h2>
              <p className="rv-sub rv-desc mt-1.5 px-6">{item.description}</p>
            </section>
          ))}
        </div>
        {items.length > 1 && (items.length <= DOTS_MAX ? (
          <div className="rv-dots mt-3" role="group" aria-label={t("phoneHome.pick")}>
            {items.map((item, i) => (
              <button key={item.key} type="button" data-phone-home-dot={i} aria-current={i === index} aria-label={item.name} onClick={() => go(i)}><span /></button>
            ))}
          </div>
        ) : <p className="mt-3 text-[13px] font-medium text-[color:var(--rv-ink-3)]">{t("phoneHome.position", { n: index + 1, total: items.length })}</p>)}
        <div className="mt-auto flex w-full flex-col items-center px-[15%] pb-[max(18px,env(safe-area-inset-bottom))]">
          <button type="button" data-phone-home-start className="rv-pill" onClick={() => startChat(current)}>{t("phoneHome.startChat")}</button>
          <button type="button" data-phone-home-create className="rv-link mt-2.5" onClick={createOwn}>{t("phoneHome.createOwn")}</button>
        </div>
      </div>
      {adding && <NewBotDialog readyBotId={adding} onClose={() => setAdding(null)} onCreated={(bot) => { setAdding(null); closePhoneHome(); openBot(dispatch, bot, showThreads); }} />}
    </div>
  );
}
