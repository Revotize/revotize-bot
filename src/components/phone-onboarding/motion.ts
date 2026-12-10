import { useEffect, useState } from "react";
import { motionAllowed, nextBlinkMs } from "@/lib/phone-onboarding";

const REDUCE = "(prefers-reduced-motion: reduce)";

function readMotion(): boolean {
  if (typeof window === "undefined") return false;
  return motionAllowed({
    systemReduce: window.matchMedia?.(REDUCE).matches ?? false,
    appReduce: document.documentElement.dataset.reducedMotion === "true",
  });
}

/** Whether these screens may move, following both the system and the app's own reduced-motion setting as they change. */
export function useMotionAllowed(): boolean {
  const [allowed, setAllowed] = useState(readMotion);
  useEffect(() => {
    const query = window.matchMedia?.(REDUCE);
    const update = () => setAllowed(readMotion());
    query?.addEventListener("change", update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduced-motion"] });
    return () => { query?.removeEventListener("change", update); observer.disconnect(); };
  }, []);
  return allowed;
}

const BLINK_MS = 140;

/** True for the moment a mascot's eyes are shut. Each mascot keeps its own jittered clock. */
export function useBlink(enabled: boolean): boolean {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    if (!enabled) { setShut(false); return; }
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setShut(true);
        timer = setTimeout(() => { setShut(false); schedule(); }, BLINK_MS);
      }, nextBlinkMs());
    };
    schedule();
    return () => clearTimeout(timer);
  }, [enabled]);
  return shut;
}
