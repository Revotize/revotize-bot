import { useCallback, useEffect, useRef, useState } from "react";
import { homeLands, phoneWidth, SETUP_MAX_MS, SETUP_MIN_MS, setupShowing } from "@/lib/phone-onboarding";
import { homeShownThisSession, markSetupSeen, openPhoneHome, setupSeenOnDevice, usePhoneHomeOpen } from "@/lib/phone-home";

/** Read once, as the app first renders: its own effects take links off the address right after. */
function landsHere(): boolean {
  if (typeof window === "undefined") return false;
  return homeLands({
    phone: phoneWidth(), desktopApp: Boolean(window.ogb), pathname: location.pathname, search: location.search, hash: location.hash,
    shownThisSession: homeShownThisSession(),
  });
}

/** What covers a phone's app: Setting up while its first data loads, then Home, or nothing. `shown` marks the moment
 * Setting up is really on screen. */
export function usePhoneLanding(phone: boolean, loaded: boolean): { cover: "setup" | "home" | null; shown: () => void } {
  const [lands] = useState(landsHere);
  const [startedAt] = useState(() => Date.now());
  const [firstTime] = useState(() => !setupSeenOnDevice());
  const [shownAt, setShownAt] = useState<number | null>(null);
  const [now, setNow] = useState(startedAt);
  const landed = useRef(false);
  const setup = lands && setupShowing({ loaded, sinceStart: now - startedAt, sinceShown: shownAt === null ? null : now - shownAt, firstTime });
  useEffect(() => {
    if (!setup) return;
    const due = loaded && shownAt !== null ? Math.min(shownAt + SETUP_MIN_MS, startedAt + SETUP_MAX_MS) : startedAt + SETUP_MAX_MS;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, due - Date.now()) + 16);
    return () => clearTimeout(timer);
  }, [setup, loaded, shownAt, startedAt]);
  useEffect(() => {
    if (!lands || setup || !loaded || landed.current) return;
    landed.current = true;
    markSetupSeen();
    openPhoneHome();
  }, [lands, setup, loaded]);
  const open = usePhoneHomeOpen();
  const shown = useCallback(() => setShownAt((at) => at ?? Date.now()), []);
  return { cover: !phone ? null : setup ? "setup" : open ? "home" : null, shown };
}
