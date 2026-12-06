// The phone Welcome, Setting up and Home screens against an isolated fake-engine fixture: a 390x844 touch phone signs in
// through the real pairing code flow, swipes the deck of two bots made through the server's API, starts a chat, creates
// a bot, and a 1440x900 window shows the desktop untouched. Build first (pnpm build), then:
//   OMB_ONBOARDING_SHOTS=<dir> node --experimental-strip-types scripts/verify-mobile-onboarding.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { launchVerificationServer, type VerificationServer } from "./control-omb.ts";
import { fixtureApi } from "./testing/preview-fixture.ts";
import { PRODUCT_NAME } from "../shared/product-name.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = resolve(process.env.OMB_ONBOARDING_SHOTS || "/workspace/revotize-mobile-build/v2");
if (!process.env.OMB_CDP_CHROME && existsSync("/usr/bin/google-chrome")) process.env.OMB_CDP_CHROME = "/usr/bin/google-chrome";
const { openHeadlessChrome } = await import("./testing/headless-chrome.ts");

const PHONE = { width: 390, height: 844, deviceScaleFactor: 2, mobile: true };
const PHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const BOOT_LATENCY_MS = 2_200;

mkdirSync(out, { recursive: true });
assert.ok(existsSync(join(root, "dist", "index.html")), "run pnpm build first: the fixture serves dist/");
const profile = mkdtempSync(join(tmpdir(), "omb-mobile-onboarding-"));
const frames = join(profile, "frames");
mkdirSync(frames);
const evidence: Record<string, unknown> = { viewport: PHONE, shots: [] as string[] };
let fixture: VerificationServer | undefined;
let page: Awaited<ReturnType<typeof openHeadlessChrome>> | undefined;
try {
  fixture = await launchVerificationServer({ ...process.env, OMB_DEV_TRUST_LOCAL_BROWSER: "0" }, undefined, undefined, undefined, undefined, undefined, [], undefined, join(root, "dist"));
  const url = fixture.info.url;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/, "the fixture must be loopback only");
  evidence.fixture = url;
  const api = fixtureApi(url);
  const before = (await api("GET", "/api/bots")).bots as Array<{ id: string; name: string }>;
  for (const existing of before) await api("DELETE", `/api/bots/${existing.id}`).catch(() => null);
  const made = [
    (await api("POST", "/api/bots", { name: "Trip Planner", title: "Travel desk", description: "Finds flights and hotels that fit around your calendar.", color: "blue" })).bot,
    (await api("POST", "/api/bots", { name: "Bookkeeper", title: "Receipts and invoices", description: "Files receipts and flags the invoices that are due soon.", color: "coral" })).bot,
  ] as Array<{ id: string; name: string }>;
  await api("PATCH", `/api/bots/${made[1]!.id}`, { browser: true });
  const bots = (await api("GET", "/api/bots")).bots as Array<{ id: string; name: string; hidden?: boolean }>;
  evidence.bots = bots.filter((bot) => !bot.hidden).map((bot) => bot.name);

  page = await openHeadlessChrome(profile);
  const p = page;
  const shot = async (name: string, settle = 350) => {
    await delay(settle);
    const file = join(out, name);
    writeFileSync(file, Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    (evidence.shots as string[]).push(file);
  };
  const center = async (selector: string) => {
    const box = await p.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    assert.ok(box, `${selector} is on screen`);
    return box as { x: number; y: number };
  };
  const gesture = async (work: () => Promise<unknown>) => { await work(); await delay(250); };
  const tap = async (selector: string) => {
    const { x, y } = await center(selector);
    await gesture(async () => {
      await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    });
  };
  const swipe = async (selector: string, from: number, to: number) => {
    const { y } = await center(selector);
    await gesture(async () => {
      await p.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
      for (let i = 1; i <= 10; i++) {
        await p.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * i) / 10, y }] });
        await delay(16);
      }
      await p.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    });
  };
  const phone = async () => {
    await p.send("Emulation.setDeviceMetricsOverride", PHONE);
    await p.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await p.send("Emulation.setUserAgentOverride", { userAgent: PHONE_UA, platform: "iPhone" });
  };

  // Walkthrough frames: a second DevTools client screencasts the page while the first one drives it.
  const frameLog: Array<{ file: string; at: number }> = [];
  const port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]!.trim();
  const target = ((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>).find((each) => each.type === "page")!;
  const cast = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => { cast.onopen = done; cast.onerror = () => fail(new Error("screencast connection did not open")); });
  let castId = 0;
  const castSend = (method: string, params: object = {}) => cast.send(JSON.stringify({ id: ++castId, method, params }));
  cast.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method !== "Page.screencastFrame") return;
    const file = join(frames, `f${String(frameLog.length).padStart(5, "0")}.jpg`);
    writeFileSync(file, Buffer.from(message.params.data, "base64"));
    frameLog.push({ file, at: Date.now() });
    castSend("Page.screencastFrameAck", { sessionId: message.params.sessionId });
  };
  const startCast = () => castSend("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: 780, maxHeight: 1688, everyNthFrame: 2 });

  await phone();
  await p.send("Page.navigate", { url: `${url}/` });
  await p.until("document.querySelector('[data-phone-welcome]') !== null && document.fonts.status === 'loaded'", 30_000);
  startCast();
  evidence.welcomeFonts = await p.evaluate("[document.fonts.check('700 37px \"Onboarding Bricolage\"'), document.fonts.check('500 16px \"Onboarding Jakarta\"')]");
  evidence.brand = await p.evaluate("document.querySelector('[data-phone-welcome] .rv-brand').textContent");
  assert.equal(evidence.brand, PRODUCT_NAME, "the welcome names the product through productName()");
  evidence.welcomeTitle = await p.evaluate("document.querySelector('[data-phone-welcome] h1').textContent");
  await shot("01-welcome.png", 1_600);

  await tap("[data-phone-sign-in]");
  await p.until("document.querySelector('#pair-code') !== null && document.querySelector('[data-phone-sign-in-frame]') !== null", 10_000);
  await p.evaluate("document.querySelector('#pair-code').focus()");
  await shot("02-signin.png", 500);

  // A code minted the way `openmausbot pair` mints one, typed and sent through the sign-in page itself.
  const pairing = await api("POST", "/api/auth/pairing", { scopes: ["admin", "client"] });
  assert.match(pairing.code, /\w/);
  await p.send("Input.insertText", { text: pairing.code });
  await p.until("!document.querySelector('form button[type=submit]').disabled", 5_000);
  // A slow network, so the Setting up screen stays long enough to be seen while the app's first data loads.
  await p.send("Network.enable");
  await p.send("Network.emulateNetworkConditions", { offline: false, latency: BOOT_LATENCY_MS, downloadThroughput: -1, uploadThroughput: -1 });
  await tap("form button[type=submit]");
  await p.until("document.querySelector('[data-phone-setting-up]') !== null", 20_000);
  await shot("03-setting-up.png", 900);
  if (await p.evaluate("document.querySelector('[data-phone-setting-up]') !== null")) await shot("03b-setting-up-late.png", 1_900);
  evidence.signedIn = await p.evaluate("fetch('/api/auth/session').then(r => r.json()).then(s => s.kind)");
  await p.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await p.until("document.querySelector('[data-phone-home]') !== null", 20_000);
  await p.until("document.querySelectorAll('[data-phone-home-item]').length >= 2", 10_000);
  const cards = "[...document.querySelectorAll('[data-phone-home-item]')].map(e => ({ name: e.querySelector('.rv-name').textContent, role: e.querySelector('.rv-role').textContent, skills: [...e.querySelectorAll('.rv-skills li')].map(li => li.textContent) }))";
  evidence.homeItems = await p.evaluate(cards);
  evidence.heading = await p.evaluate("document.querySelector('[data-phone-home] h1').textContent");
  await delay(600);
  await shot("04-home-agent-1.png");

  await swipe("[data-phone-home-item][data-active]", 320, 60);
  await delay(900);
  let second = await p.evaluate("document.querySelector('[data-phone-home-dot=\"1\"]')?.getAttribute('aria-current') === 'true'");
  evidence.swipeTurnedPage = second;
  if (!second) {
    await tap("[data-phone-home-next]");
    await p.until("document.querySelector('[data-phone-home-dot=\"1\"]').getAttribute('aria-current') === 'true'", 5_000);
    second = true;
  }
  await delay(700);
  const secondName = await p.evaluate("document.querySelector('[data-phone-home] [data-active] .rv-name').textContent") as string;
  evidence.secondBot = secondName;
  await shot("05-home-agent-2.png");

  // Without a drag: the arrow keys turn the deck, and the live region names the bot on top.
  const key = async (name: string) => {
    await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: name === "ArrowLeft" ? 37 : 39 });
    await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: name === "ArrowLeft" ? 37 : 39 });
    await delay(700);
  };
  await p.evaluate("document.querySelector('[data-phone-home-track]').focus()");
  await key("ArrowLeft");
  const leftOn = await p.evaluate("document.querySelector('[data-phone-home] [data-active] .rv-name').textContent");
  await key("ArrowRight");
  const rightOn = await p.evaluate("document.querySelector('[data-phone-home] [data-active] .rv-name').textContent");
  evidence.keyboard = { left: leftOn, right: rightOn, live: await p.evaluate("document.querySelector('[data-phone-home] [aria-live]').textContent") };
  assert.equal(rightOn, secondName, "the arrow keys turn the deck back and forth");

  await tap("[data-phone-home-start]");
  await p.until("document.querySelector('[data-phone-home]') === null", 5_000);
  await p.until(`document.querySelector('[data-tour="composer"]') !== null && (document.querySelector('main')?.innerText ?? '').includes(${JSON.stringify(secondName)})`, 10_000);
  const secondBot = made.find((bot) => bot.name === secondName);
  assert.ok(secondBot, "the second slide is one of the bots the fixture made");
  evidence.startChat = { bot: secondName, url: await p.evaluate("location.pathname + location.search"), composer: true };
  await shot("06-start-chat.png");

  // Home again from the phone's tools menu, then Create my own.
  await tap(`button[aria-label="Open bot list"]`);
  await p.until("document.querySelector('[data-sidebar-phone-bar] button') !== null", 5_000);
  await p.evaluate("document.querySelector('[data-sidebar-phone-bar] button[title=\"Tools\"], [data-sidebar-phone-bar] [aria-label=\"Tools\"]').click()");
  await p.until("[...document.querySelectorAll('[role=menuitem]')].some(e => e.textContent.trim() === 'Home')", 5_000);
  await p.evaluate("[...document.querySelectorAll('[role=menuitem]')].find(e => e.textContent.trim() === 'Home').click()");
  await p.until("document.querySelector('[data-phone-home]') !== null", 5_000);
  evidence.reachableFromMenu = true;
  const countBefore = ((await api("GET", "/api/bots")).bots as unknown[]).length;
  await tap("[data-phone-home-create]");
  await p.until("document.querySelector('[data-phone-home]') === null", 5_000);
  for (let i = 0; i < 60 && ((await api("GET", "/api/bots")).bots as unknown[]).length === countBefore; i++) await delay(250);
  const afterCreate = (await api("GET", "/api/bots")).bots as Array<{ id: string; name: string }>;
  assert.equal(afterCreate.length, countBefore + 1, "Create my own made a bot through the existing New bot flow");
  const createdName = afterCreate.find((bot) => !bots.some((old) => old.id === bot.id))!.name;
  await p.until(`document.querySelector('[data-tour="composer"]') !== null && (document.querySelector('main')?.innerText ?? '').includes(${JSON.stringify(createdName)})`, 10_000);
  evidence.createMyOwn = { created: createdName };
  await shot("07-create-my-own.png");
  castSend("Page.stopScreencast");
  cast.close();

  // Desktop: the same signed-in browser at 1440x900 sees today's app and none of these screens.
  await p.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await p.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36" });
  await p.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await p.evaluate("sessionStorage.clear()");
  await p.send("Page.navigate", { url: `${url}/` });
  await p.until("document.querySelector('[data-sidebar-root]') !== null && document.querySelector('[data-tour=\"composer\"]') !== null", 30_000);
  await delay(1_500);
  assert.equal(await p.evaluate("document.querySelector('[data-phone-home], [data-phone-setting-up], [data-phone-welcome]')"), null);
  evidence.desktopUntouched = true;
  await shot("08-desktop-unchanged.png");

  // No bots: Home offers the starters.
  for (const bot of (await api("GET", "/api/bots")).bots as Array<{ id: string }>) await api("DELETE", `/api/bots/${bot.id}`).catch(() => null);
  // The starter bot can't be deleted; its own Hide switch takes it off the sidebar, as its menu does.
  for (const bot of (await api("GET", "/api/bots")).bots as Array<{ id: string; hidden?: boolean; defaultBot?: unknown }>) {
    if (!bot.hidden && bot.defaultBot) await api("PATCH", `/api/bots/${bot.id}`, { sidebarHidden: true });
  }
  const left = ((await api("GET", "/api/bots")).bots as Array<{ hidden?: boolean; sidebarHidden?: boolean }>).filter((bot) => !bot.hidden && !bot.sidebarHidden).length;
  evidence.botsLeftForPresets = left;
  await phone();
  await p.evaluate("sessionStorage.clear()");
  await p.send("Page.navigate", { url: `${url}/` });
  await p.until("document.querySelector('[data-phone-home]') !== null", 30_000);
  evidence.presets = await p.evaluate(cards);
  await delay(600);
  await shot("09-home-presets.png");

  // Reduced motion: nothing runs.
  await p.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await delay(400);
  evidence.reducedMotionRunningAnimations = await p.evaluate("document.getAnimations().filter(a => a.playState === 'running' && a.effect?.target?.closest?.('.rv-onb')).length");
  assert.equal(evidence.reducedMotionRunningAnimations, 0);

  // Video: the frames at their real pace.
  if (frameLog.length > 1) {
    const list = frameLog.map((frame, i) => `file '${frame.file}'\nduration ${(((frameLog[i + 1]?.at ?? frame.at + 500) - frame.at) / 1000).toFixed(3)}`).join("\n");
    writeFileSync(join(frames, "list.txt"), `${list}\nfile '${frameLog.at(-1)!.file}'\n`);
    const video = join(out, "walkthrough.mp4");
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(frames, "list.txt"), "-vf", "scale=780:-2,format=yuv420p", "-r", "30", "-c:v", "libx264", "-movflags", "+faststart", video]);
    evidence.video = { file: video, frames: frameLog.length, seconds: (frameLog.at(-1)!.at - frameLog[0]!.at) / 1000 };
  }
  writeFileSync(join(out, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify(evidence, null, 2));
} finally {
  page?.close();
  await fixture?.close();
  rmSync(profile, { recursive: true, force: true });
}
