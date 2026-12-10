import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import type { LocaleKey } from "@/locales";
import { HeroBlob, WelcomeMascot } from "./art";
import { MASCOT_GRADIENTS } from "./home-items";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

const TAGLINES: readonly LocaleKey[] = ["phoneWelcome.tagline.team", "phoneWelcome.tagline.handoff", "phoneWelcome.tagline.anywhere"];

function Welcome({ onSignIn }: { onSignIn: () => void }) {
  const motion = useMotionAllowed();
  const [page, setPage] = useState(0);
  const swipe = useRef<number | null>(null);
  const turn = (step: number) => setPage((current) => Math.min(TAGLINES.length - 1, Math.max(0, current + step)));
  return (
    <main data-phone-welcome className="rv-onb flex flex-col" data-motion={motion ? "full" : "still"}>
      <HeroBlob motion={motion} className="rv-hero rv-breathe" />
      <div className="relative flex flex-1 flex-col justify-end px-5 pb-[max(22px,env(safe-area-inset-bottom))]">
        <div className="rv-friends mb-[3dvh]">
          <div className="rv-friend rv-friend-pink" data-picked={page === 1 || undefined}>
            <WelcomeMascot shape="flower" gradient={["#EE58C0", "#F9A6DE"]} tilt={-14} motion={motion} className="rv-bob-2" />
          </div>
          <div className="rv-friend rv-friend-blue" data-picked={page === 2 || undefined}>
            <WelcomeMascot shape="cloud" gradient={["#3F98F5", "#93D2FF"]} tilt={14} motion={motion} className="rv-bob-3" />
          </div>
          <div className="rv-friend rv-friend-green" data-picked={page === 0 || undefined}>
            <WelcomeMascot shape="circle" gradient={MASCOT_GRADIENTS.green} motion={motion} className="rv-bob" />
          </div>
        </div>
        <div className="rv-dots" role="tablist" aria-label={t("phoneWelcome.pages", { app: productName() })}>
          {TAGLINES.map((key, index) => (
            <button key={key} type="button" role="tab" aria-selected={index === page} aria-label={t("phoneWelcome.page", { n: index + 1, total: TAGLINES.length })} onClick={() => setPage(index)}><span /></button>
          ))}
        </div>
        <h1 className="rv-title mt-[2.4dvh] text-center text-[31px] uppercase">{productName()}</h1>
        <p
          key={page}
          role="tabpanel"
          aria-live="polite"
          className="rv-sub rv-rise mx-auto mt-2.5 min-h-[45px] max-w-[270px] text-center [text-wrap:balance]"
          onPointerDown={(event) => { swipe.current = event.clientX; }}
          onPointerUp={(event) => {
            if (swipe.current === null) return;
            const dx = event.clientX - swipe.current;
            swipe.current = null;
            if (Math.abs(dx) > 30) turn(dx < 0 ? 1 : -1);
          }}
        >
          {t(TAGLINES[page]!)}
        </p>
        <div className="rv-glow mt-[3.6dvh]">
          <button type="button" data-phone-sign-in className="rv-pill" onClick={onSignIn}>{t("phoneWelcome.signIn")}</button>
        </div>
      </div>
    </main>
  );
}

/** The existing sign-in page in this look: a peek of the hero above it and a way back to the welcome. */
function SignInFrame({ children, onBack }: { children: ReactNode; onBack: () => void }) {
  const motion = useMotionAllowed();
  return (
    <div data-phone-sign-in-frame data-skin="daylight" className="rv-onb rv-signin" data-motion={motion ? "full" : "still"}>
      <HeroBlob motion={motion} className="rv-signin-hero" />
      <button type="button" className="rv-round rv-signin-back" aria-label={t("phoneWelcome.back")} onClick={onBack}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      {children}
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
