import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { Mascot, Signal, Sparkle, type Mood } from "./art";
import { CREW_LOOK, LINEUP, MASCOT_TINTS, type CrewKind } from "./crew";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

/** A taped-on to-do note, two items ticked off: what the crew is for. */
function TodoNote() {
  return (
    <div className="rv-note">
      <span className="rv-tape" />
      {[0.78, 0.56, 0.68].map((width, i) => (
        <span key={width} className="rv-note-row" data-done={i < 2 || undefined}>
          <span className="rv-check">
            {i < 2 && <svg viewBox="0 0 12 12"><path d="M2.5 6.4l2.3 2.2L9.6 3.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
          </span>
          <span className="rv-note-line" style={{ width: `${width * 100}%` }} />
        </span>
      ))}
    </div>
  );
}

/** The crew standing on the sheet's top edge. Tapping one makes it happy for a moment. */
function Lineup({ motion }: { motion: boolean }) {
  const [poked, setPoked] = useState<CrewKind | null>(null);
  useEffect(() => {
    if (!poked) return;
    const timer = setTimeout(() => setPoked(null), 900);
    return () => clearTimeout(timer);
  }, [poked]);
  return (
    <div className="rv-lineup" aria-hidden="true">
      {LINEUP.map((kind, i) => (
        <div key={kind} className={`rv-crew rv-crew-${kind}`} style={{ "--rv-i": i } as CSSProperties} onPointerDown={() => setPoked(kind)}>
          <Mascot kind={kind} tint={MASCOT_TINTS[CREW_LOOK[kind]]} mood={poked === kind ? "happy" : "idle"} blink={motion} wave={kind === "pip"} className="rv-bob" />
        </div>
      ))}
    </div>
  );
}

function Welcome({ onSignIn }: { onSignIn: () => void }) {
  const motion = useMotionAllowed();
  return (
    <main data-phone-welcome data-skin="daylight" className="rv-onb rv-welcome" data-motion={motion ? "full" : "still"}>
      <div className="rv-grid" aria-hidden="true" />
      <header className="rv-topbar">
        <span className="rv-brand"><span className="rv-brand-mark" aria-hidden="true" />{productName()}</span>
      </header>
      <div className="rv-sky" aria-hidden="true">
        <TodoNote />
        <Signal className="rv-signal" />
        <Sparkle className="rv-spark rv-spark-a" color="#5B3DF5" />
        <Sparkle className="rv-spark rv-spark-b" />
        <Sparkle className="rv-spark rv-spark-c" color="#F4A57F" />
      </div>
      <section className="rv-sheet">
        <Lineup motion={motion} />
        <div className="rv-sheet-body">
          <p className="rv-eyebrow">{t("phoneWelcome.hello", { app: productName() })}</p>
          <h1 className="rv-display rv-display-xl">{t("phoneWelcome.title")}</h1>
          <p className="rv-sub mt-3">{t("phoneWelcome.tagline", { app: productName() })}</p>
          <button type="button" data-phone-sign-in className="rv-btn rv-btn-primary mt-7" onClick={onSignIn}>{t("phoneWelcome.signIn")}</button>
          <p className="rv-hint mt-3.5">{t("phoneWelcome.hint")}</p>
        </div>
      </section>
    </main>
  );
}

/** Two crew members peek over the sign-in sheet and look down at the field being filled in. */
function SignInFrame({ children, onBack }: { children: ReactNode; onBack: () => void }) {
  const motion = useMotionAllowed();
  const [mood, setMood] = useState<Mood>("idle");
  return (
    <div
      data-phone-sign-in-frame
      data-skin="daylight"
      className="rv-onb rv-signin"
      data-motion={motion ? "full" : "still"}
      onFocus={(event) => setMood(event.target instanceof HTMLInputElement ? "curious" : "idle")}
      onBlur={() => setMood("idle")}
      onSubmit={() => setMood("happy")}
    >
      <div className="rv-grid" aria-hidden="true" />
      <button type="button" className="rv-square rv-signin-back" aria-label={t("phoneWelcome.back")} onClick={onBack}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      <div className="rv-peek" aria-hidden="true">
        <Mascot kind="kip" tint={MASCOT_TINTS.coral} mood={mood} look={[0.4, 1]} blink={motion} className="rv-peek-a" />
        <Mascot kind="pip" tint={MASCOT_TINTS.purple} mood={mood} look={[-0.2, 1]} blink={motion} className="rv-peek-b" />
        <Sparkle className="rv-spark rv-spark-d" color="#5B3DF5" />
      </div>
      <div className="rv-signin-sheet">{children}</div>
    </div>
  );
}

/**
 * A phone's way in: the Welcome, then the app's own sign-in page exactly as it works everywhere else. Back returns to
 * the welcome; the sign-in page's codes, links and checks are untouched.
 */
export function PhoneSignIn({ signIn }: { signIn: ReactNode }) {
  const [step, setStep] = useState<"welcome" | "sign-in">("welcome");
  useEffect(() => {
    const back = () => setStep("welcome");
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  const toSignIn = () => {
    history.pushState(history.state, "", location.href);
    setStep("sign-in");
  };
  if (step === "sign-in") return <SignInFrame onBack={() => history.back()}>{signIn}</SignInFrame>;
  return <Welcome onSignIn={toSignIn} />;
}
