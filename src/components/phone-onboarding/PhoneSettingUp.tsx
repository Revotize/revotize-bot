import { useEffect } from "react";
import { t } from "@/lib/i18n";
import { productName } from "@/lib/brand";
import { CritterCrowd, DotSpinner, TealSquircle } from "./art";
import { useMotionAllowed } from "./motion";
import "./onboarding.css";

/** What a phone sees while the app's first data loads after sign-in. */
export function PhoneSettingUp({ onShown }: { onShown: () => void }) {
  const motion = useMotionAllowed();
  useEffect(onShown, [onShown]);
  return (
    <div data-phone-setting-up data-skin="daylight" role="status" aria-busy="true" className="rv-onb rv-layer" data-motion={motion ? "full" : "still"}>
      <div className="rv-setup-sky" />
      <div className="relative flex flex-1 flex-col items-center px-6">
        <div className="mt-[7dvh]"><CritterCrowd motion={motion} /></div>
        <div className="mt-[6dvh] w-[58px] rv-bob"><TealSquircle motion={motion} /></div>
        <h1 className="rv-rise mt-5 max-w-[320px] text-center text-[34px] font-semibold leading-[1.12] tracking-[-0.01em]">{t("phoneSetup.title", { app: productName() })}</h1>
        <p className="rv-sub mt-3 text-center">{t("phoneSetup.sub")}</p>
        <div className="mt-auto mb-[max(56px,calc(env(safe-area-inset-bottom)+40px))]"><DotSpinner /></div>
      </div>
    </div>
  );
}
