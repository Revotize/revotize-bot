import { describe, expect, it } from "vitest";
import { homeLands, motionAllowed, nextBlinkMs, SETUP_MAX_MS, SETUP_MIN_MS, setupShowing, welcomeFirst } from "./phone-onboarding";

const phone = { phone: true, desktopApp: false, hash: "", search: "", reason: null };

describe("welcomeFirst", () => {
  it("shows the welcome to a signed-out phone with nothing to say", () => {
    expect(welcomeFirst(phone)).toBe(true);
  });

  it("keeps desktop widths and the desktop app on the sign-in page", () => {
    expect(welcomeFirst({ ...phone, phone: false })).toBe(false);
    expect(welcomeFirst({ ...phone, desktopApp: true })).toBe(false);
  });

  it("skips the welcome when the sign-in page has a code, a credential, an invite or a reason", () => {
    expect(welcomeFirst({ ...phone, hash: "#code=ABCD-EFGH-IJKL" })).toBe(false);
    expect(welcomeFirst({ ...phone, hash: "#x=1&code=ABCD" })).toBe(false);
    expect(welcomeFirst({ ...phone, hash: "#signin=omb_pair_x" })).toBe(false);
    expect(welcomeFirst({ ...phone, search: "?email=a%40b.c" })).toBe(false);
    expect(welcomeFirst({ ...phone, reason: "Your session ended." })).toBe(false);
  });

  it("still welcomes a browser whose only note is how to sign in", () => {
    expect(welcomeFirst({ ...phone, reason: "this browser is not signed in", reasonKey: "serverError.auth.browserNotSignedIn" })).toBe(true);
    expect(welcomeFirst({ ...phone, reason: "Your session expired", reasonKey: "serverError.auth.sessionExpired" })).toBe(false);
  });

  it("still welcomes with an unrelated hash", () => {
    expect(welcomeFirst({ ...phone, hash: "#about" })).toBe(true);
  });
});

describe("homeLands", () => {
  const opened = { phone: true, desktopApp: false, pathname: "/", search: "", hash: "", shownThisSession: false };

  it("lands on Home when a phone opens the app with nothing asked for", () => {
    expect(homeLands(opened)).toBe(true);
    expect(homeLands({ ...opened, search: "?" })).toBe(true);
  });

  it("goes straight to a requested thread or page", () => {
    expect(homeLands({ ...opened, search: "?thread=t1&bot=b1" })).toBe(false);
    expect(homeLands({ ...opened, search: "?desktop-settings=phone" })).toBe(false);
    expect(homeLands({ ...opened, hash: "#x" })).toBe(false);
    expect(homeLands({ ...opened, pathname: "/desktop-viewer" })).toBe(false);
  });

  it("stays away on desktop, in the desktop app and after it showed in this tab", () => {
    expect(homeLands({ ...opened, phone: false })).toBe(false);
    expect(homeLands({ ...opened, desktopApp: true })).toBe(false);
    expect(homeLands({ ...opened, shownThisSession: true })).toBe(false);
  });
});

describe("setupShowing", () => {
  it("shows while loading, up to its ceiling from the app's start", () => {
    expect(setupShowing({ loaded: false, sinceStart: 0, sinceShown: null, firstTime: false })).toBe(true);
    expect(setupShowing({ loaded: false, sinceStart: SETUP_MAX_MS - 1, sinceShown: 10, firstTime: true })).toBe(true);
    expect(setupShowing({ loaded: false, sinceStart: SETUP_MAX_MS, sinceShown: 10, firstTime: true })).toBe(false);
    expect(setupShowing({ loaded: true, sinceStart: SETUP_MAX_MS, sinceShown: 0, firstTime: true })).toBe(false);
  });

  it("holds its minimum from when it appeared, only the first time on a device", () => {
    expect(setupShowing({ loaded: true, sinceStart: 5_000, sinceShown: null, firstTime: true })).toBe(true);
    expect(setupShowing({ loaded: true, sinceStart: 5_000, sinceShown: 100, firstTime: true })).toBe(true);
    expect(setupShowing({ loaded: true, sinceStart: 5_000, sinceShown: SETUP_MIN_MS, firstTime: true })).toBe(false);
    expect(setupShowing({ loaded: true, sinceStart: 100, sinceShown: 100, firstTime: false })).toBe(false);
  });
});

describe("motion", () => {
  it("is still when the system or the app asks for less motion", () => {
    expect(motionAllowed({ systemReduce: false, appReduce: false })).toBe(true);
    expect(motionAllowed({ systemReduce: true, appReduce: false })).toBe(false);
    expect(motionAllowed({ systemReduce: false, appReduce: true })).toBe(false);
  });

  it("blinks every few seconds with jitter", () => {
    expect(nextBlinkMs(() => 0)).toBe(2_600);
    expect(nextBlinkMs(() => 1)).toBe(6_000);
    expect(nextBlinkMs(() => 0.5)).toBe(4_300);
  });
});
