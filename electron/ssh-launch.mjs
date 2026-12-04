// Launching onto a server this app set up over ssh: the window says it is connecting while the tunnel opens, and a
// server that doesn't answer in time leaves the app on This computer only until it answers again.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const LOCAL_ID = "local";
export const LAUNCH_WAIT_MS = 15_000;

const escapeText = (value) => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** The window's page while the tunnel opens, in the window's own colours (window-chrome.mjs windowBackground). */
export function connectingPage(name, t) {
  return "data:text/html;charset=utf-8," + encodeURIComponent(`<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="dark light">
<title>${escapeText(t("native.sshLaunch.connecting", { name }))}</title>
<style>
:root{--bg:#fcfcfc;--ink:#1a1a1a;--soft:#1a1a1a22}
@media (prefers-color-scheme:dark){:root{--bg:#121212;--ink:#fcfcfc;--soft:#fcfcfc22}}
html,body{margin:0;height:100vh;background:var(--bg);color:var(--ink);font:14px -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif}
main{height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:0 16px;text-align:center}
.spin{width:20px;height:20px;border-radius:50%;border:2px solid var(--soft);border-top-color:var(--ink);animation:spin .9s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.spin{animation:none}}
p{margin:0;opacity:.72;overflow-wrap:anywhere}
</style><main role="status"><div class="spin" aria-hidden="true"></div><p>${escapeText(t("native.sshLaunch.connecting", { name }))}</p></main>`);
}

/** Why the server didn't answer, from its tunnel. */
function reasonOf(tunnel, t) {
  if (tunnel?.state === "noServer") return t("native.sshLaunch.reason.noServer");
  if (tunnel?.state === "down") return t("native.sshLaunch.reason.down");
  return t("native.sshLaunch.reason.slow");
}

/** The fallback outlives a quit, so a launch before the server answers again still knows to go back. */
export function launchFallbackFile(file) {
  return {
    read() {
      try {
        const saved = JSON.parse(readFileSync(file, "utf8"));
        return typeof saved?.id === "string" ? { id: saved.id, chose: saved.chose === true } : null;
      } catch { return null; }
    },
    write(value) {
      try {
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, JSON.stringify(value ?? {}));
      } catch {}
    },
  };
}

/** How often a server that answers again looks once more whether the window shows This computer yet. */
const SHOWING_EVERY_MS = 5_000;

/**
 * `tunnels`: ready(id, ms) and view(). `entries()`: the saved list. `activeId()`: the saved place on screen.
 * `showingLocal()`: the window shows This computer's own page (not My Cloud, which leaves `activeId` as it was).
 * `switchTo(id)`: main's own switch. `dialog`: Electron's. `parent()`: the main window, since on macOS (Electron 43) only
 * a message box with a parent window can be closed through its AbortSignal. `store`: launchFallbackFile.
 * After a fallback, the server answering again switches back by itself unless the person chose to stay on This computer;
 * then it asks once. Going to any other place drops it.
 */
export function createSshLaunch({ tunnels, entries, activeId, showingLocal = () => true, switchTo, dialog, parent = () => null, t, store, waitMs = LAUNCH_WAIT_MS,
  timers = { setTimeout, clearTimeout }, log = () => {} }) {
  let fallen = store.read();
  let asking = null;
  let offering = false;
  let later = null;

  const box = (options) => {
    const win = parent();
    return win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options);
  };
  const forget = () => {
    fallen = null;
    asking?.abort();
    asking = null;
    timers.clearTimeout(later);
    later = null;
    store.write(null);
  };
  const save = () => store.write(fallen);

  async function fallBack(entry) {
    const reason = reasonOf(tunnels.view()[entry.id], t);
    log(`ssh launch: ${entry.id} didn't answer in ${Math.round(waitMs / 1000)} s (${tunnels.view()[entry.id]?.state ?? "no tunnel"}); This computer until it does`);
    fallen = { id: entry.id, chose: false };
    save();
    await switchTo(LOCAL_ID);
    void tellWhy(entry, reason);
  }

  async function tellWhy(entry, reason) {
    const controller = new AbortController();
    asking = controller;
    const answer = await box({
      type: "warning", buttons: [t("native.common.ok"), t("native.sshLaunch.stay")], defaultId: 0, cancelId: 0, signal: controller.signal,
      message: t("native.dialog.unreachable.title", { name: entry.name }),
      detail: t("native.sshLaunch.fellBack", { reason, name: entry.name }),
    }).catch(() => ({ response: 0 }));
    if (asking === controller) asking = null;
    if (answer.response === 1 && fallen?.id === entry.id) { fallen.chose = true; save(); }
  }

  async function answered(entry) {
    if (!fallen.chose) {
      log(`ssh launch: ${entry.id} answers again; back to it`);
      forget();
      await switchTo(entry.id);
      return;
    }
    if (offering) return;
    offering = true;
    const { response } = await box({
      type: "info", buttons: [t("native.sshLaunch.switchBack"), t("native.sshLaunch.notNow")], defaultId: 0, cancelId: 1,
      message: t("native.sshLaunch.back", { name: entry.name }),
    }).catch(() => ({ response: 1 }));
    offering = false;
    if (fallen?.id !== entry.id) return;
    forget();
    if (response === 0 && activeId() === LOCAL_ID) await switchTo(entry.id);
  }

  function look() {
    timers.clearTimeout(later);
    later = null;
    if (!fallen || tunnels.view()[fallen.id]?.state !== "up") return;
    const entry = entries().find((candidate) => candidate.id === fallen.id && candidate.ssh);
    if (!entry || activeId() !== LOCAL_ID) { forget(); return; }
    if (!showingLocal()) { later = timers.setTimeout(look, SHOWING_EVERY_MS); later?.unref?.(); return; }
    void answered(entry);
  }

  return {
    /** At launch, for the window showing a server set up over ssh: connecting, then its page or the fallback. */
    async open(win, entry) {
      await win.loadURL(connectingPage(entry.name, t)).catch(() => {});
      const up = await tunnels.ready(entry.id, waitMs);
      if (win.isDestroyed() || activeId() !== entry.id) return;
      if (up) { await win.loadURL(entry.origin).catch(() => {}); return; }
      await fallBack(entry);
    },
    /** Each change to the tunnels: the server it fell back from opening again. */
    tunnelsChanged(view) {
      if (fallen && view[fallen.id]?.state === "up") look();
    },
    /** Each change to the saved list: a place chosen other than This computer ends the wait. */
    placeChanged(id) {
      if (fallen && id !== undefined && id !== LOCAL_ID) forget();
    },
    pending: () => (fallen ? { ...fallen } : null),
  };
}
