import { useLayoutEffect, useRef } from "react";

const EDGE = 8;

export function fitInViewport(at: { x: number; y: number }, size: { width: number; height: number }, viewport: { width: number; height: number }) {
  return {
    left: Math.max(EDGE, Math.min(at.x, viewport.width - size.width - EDGE)),
    top: Math.max(EDGE, Math.min(at.y, viewport.height - size.height - EDGE)),
  };
}

/** Keeps a menu sheet drawn at `at` whole on screen, measured after layout so its real height counts. */
export function useMenuInViewport<T extends HTMLElement = HTMLDivElement>(at: { x: number; y: number } | null | undefined) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !at) return;
    const place = () => {
      const { left, top } = fitInViewport(at, { width: element.offsetWidth, height: element.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
      element.style.left = `${left}px`;
      element.style.top = `${top}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [at]);
  return ref;
}
