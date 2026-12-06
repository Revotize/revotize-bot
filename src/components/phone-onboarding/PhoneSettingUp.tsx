import { useEffect, type CSSProperties } from "react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { Mascot, Sparkle } from "./art";
import { CREW_LOOK, LINEUP, MASCOT_TINTS } from "./crew";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

/** What a phone sees while the app's first data loads after sign-in: the crew builds itself, one at a time, and waves. */
export function PhoneSettingUp({ onShown }: { onShown: () => void }) {
  const motion = useMotionAllowed();
  useEffect(onShown, [onShown]);
  return (
    <div data-phone-setting-up data-skin="daylight" role="status" aria-busy="true" className="rv-onb rv-layer rv-setup" data-motion={motion ? "full" : "still"}>
      <div className="rv-grid" aria-hidden="true" />
      <div className="relative flex flex-1 flex-col items-center justify-center px-5 pb-[env(safe-area-inset-bottom)]">
        <div className="rv-bay" aria-hidden="true">
          <Sparkle className="rv-spark rv-spark-e" color="#5B3DF5" />
          <Sparkle className="rv-spark rv-spark-f" />
          <div className="rv-line-crew">
            {LINEUP.map((kind, i) => (
              <div key={kind} className="rv-build" style={{ "--rv-i": i } as CSSProperties}>
                <Mascot kind={kind} tint={MASCOT_TINTS[CREW_LOOK[kind]]} mood={i % 2 ? "sleepy" : "idle"} blink={motion} wave />
              </div>
            ))}
          </div>
          <div className="rv-belt" />
        </div>
        <h1 className="rv-display rv-display-lg mt-9 max-w-[320px] text-center">{t("phoneSetup.title")}</h1>
        <p className="rv-sub mt-3 max-w-[300px] text-center">{t("phoneSetup.sub", { app: productName() })}</p>
        <div className="rv-plug mt-8" aria-hidden="true">
          {LINEUP.map((kind, i) => <span key={kind} style={{ "--rv-i": i } as CSSProperties} />)}
        </div>
      </div>
    </div>
  );
}
