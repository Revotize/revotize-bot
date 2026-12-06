import { PHONE_LAYOUT } from "./use-media-query";

/** Where the signed-out page stands when it decides what a phone sees first. */
export interface SignedOutPlace {
  phone: boolean;
  /** The desktop app (window.ogb) keeps its own sign-in, never the phone welcome. */
  desktopApp: boolean;
  /** location.hash before anything takes a code or a sign-in credential off it. */
  hash: string;
  /** location.search before anything takes an invited email off it. */
  search: string;
  /** A sentence the sign-in page would show: session ended, a refusal, a failed browser sign-in, service trust. */
  reason: string | null;
  reasonKey?: string;
}

/** The plain signed-out state's own note (how to sign in): it still shows a tap later, on the sign-in page. */
const SIGNED_OUT_NOTES = new Set(["serverError.auth.browserNotSignedIn"]);

/**
 * Whether a phone sees the Welcome screen before the sign-in page. Anything the sign-in page has to say or fill in
 * (a code from a link, a sign-in credential, an invited email, a reason) skips it, so nothing is hidden behind a tap.
 */
export function welcomeFirst(place: SignedOutPlace): boolean {
  if (!place.phone || place.desktopApp) return false;
  if (place.reason && !(place.reasonKey && SIGNED_OUT_NOTES.has(place.reasonKey))) return false;
  if (/[#&](?:code|signin)=/.test(place.hash)) return false;
  return !new URLSearchParams(place.search).has("email");
}

export function phoneWidth(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PHONE_LAYOUT).matches;
}

/** Where the app opened, read before the app's own effects take links off the address. */
export interface OpenedPlace {
  phone: boolean;
  desktopApp: boolean;
  pathname: string;
  search: string;
  hash: string;
  /** This tab already showed or dismissed Home, so a reload keeps the conversation it was on. */
  shownThisSession: boolean;
}

/** Home is the phone's landing screen when the app opens with nothing asked for: any query or hash is a request. */
export function homeLands(place: OpenedPlace): boolean {
  if (!place.phone || place.desktopApp || place.shownThisSession) return false;
  return place.pathname === "/" && place.search.replace(/^\?/, "") === "" && place.hash.replace(/^#/, "") === "";
}

export const SETUP_MIN_MS = 1_200;
export const SETUP_MAX_MS = 12_000;

/**
 * Whether the Setting up screen still shows. It never outlasts SETUP_MAX_MS from the app's start, so a boot that stalls
 * falls through to the app's own loading and error lines. The first time on a device it stays SETUP_MIN_MS from when it
 * first appeared, so it reads as a moment, not a flash; later opens show it only while the data is really loading.
 */
export function setupShowing({ loaded, sinceStart, sinceShown, firstTime }: { loaded: boolean; sinceStart: number; sinceShown: number | null; firstTime: boolean }): boolean {
  if (sinceStart >= SETUP_MAX_MS) return false;
  if (!loaded) return true;
  return firstTime && (sinceShown === null || sinceShown < SETUP_MIN_MS);
}

/** Still when the person's system asks for less motion or the app's own setting does. */
export function motionAllowed({ systemReduce, appReduce }: { systemReduce: boolean; appReduce: boolean }): boolean {
  return !systemReduce && !appReduce;
}

/** The gap before a mascot's next blink: about every four seconds, never in step with its neighbours. */
export function nextBlinkMs(random: () => number = Math.random): number {
  return Math.round(2_600 + random() * 3_400);
}
