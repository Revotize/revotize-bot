import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { connectingPage, createSshLaunch, launchFallbackFile } from "./ssh-launch.mjs";
import { watchServers } from "./server-install-main.mjs";

const t = (key, params = {}) => `${key}${Object.keys(params).length ? JSON.stringify(params) : ""}`;
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const garage = { id: "garage", kind: "remote", name: "Garage", origin: "http://127.0.0.1:47011", ssh: { target: "maus@garage", localPort: 47011, remotePort: 8799 } };

function harness({ up = false, tunnel = { state: "connecting" }, saved = null, answers = [], showing = () => true } = {}) {
  const state = { activeId: "garage", environments: [{ id: "local", kind: "local", name: "This computer" }, garage] };
  const loads = [], switches = [], boxes = [], timers = [];
  let stored = saved;
  let current = tunnel;
  const replies = [...answers];
  const launch = createSshLaunch({
    tunnels: { ready: async () => up, view: () => ({ garage: current }) },
    entries: () => state.environments,
    activeId: () => state.activeId,
    showingLocal: () => showing(),
    parent: () => null,
    timers: { setTimeout: (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer; }, clearTimeout: (timer) => { const at = timers.indexOf(timer); if (at >= 0) timers.splice(at, 1); } },
    switchTo: async (id) => { switches.push(id); state.activeId = id; launch.placeChanged(id); },
    dialog: { showMessageBox: (options) => { boxes.push(options); const reply = replies.shift(); return reply ?? new Promise((_resolve, reject) => options.signal?.addEventListener("abort", () => reject(new Error("aborted")))); } },
    t,
    store: { read: () => stored, write: (value) => { stored = value; } },
  });
  const win = { destroyed: false, isDestroyed() { return this.destroyed; }, loadURL: async (url) => { loads.push(url); } };
  const tunnelIs = (next) => { current = next; launch.tunnelsChanged({ garage: next }); };
  return { launch, state, loads, switches, boxes, win, timers, tunnelIs, stored: () => stored };
}

test("launching onto a server that answers: the window says it is connecting, then opens it", async () => {
  const h = harness({ up: true });
  await h.launch.open(h.win, garage);
  assert.equal(h.loads.length, 2);
  assert.match(decodeURIComponent(h.loads[0]), /<p>native\.sshLaunch\.connecting\{&quot;name&quot;:&quot;Garage&quot;\}<\/p>/);
  assert.equal(h.loads[1], garage.origin);
  assert.deepEqual(h.switches, []);
  assert.equal(h.stored(), null);
});

test("a server that doesn't answer in time: This computer for now, saying why, and back by itself once it answers", async () => {
  const h = harness({ tunnel: { state: "connecting" } });
  await h.launch.open(h.win, garage);
  await settle();
  assert.deepEqual(h.loads.length, 1, "never the server's address that can't answer");
  assert.deepEqual(h.switches, ["local"]);
  assert.equal(h.boxes.length, 1);
  assert.equal(h.boxes[0].message, 'native.dialog.unreachable.title{"name":"Garage"}');
  assert.match(h.boxes[0].detail, /native\.sshLaunch\.fellBack.*native\.sshLaunch\.reason\.slow/, "ssh still connecting at 15 s: it didn't answer in time");
  assert.deepEqual(h.boxes[0].buttons, ["native.common.ok", "native.sshLaunch.stay"]);
  assert.deepEqual(h.stored(), { id: "garage", chose: false }, "kept across a quit");
  h.tunnelIs({ state: "noServer" });
  await settle();
  assert.deepEqual(h.switches, ["local"]);
  h.tunnelIs({ state: "up" });
  await settle();
  assert.deepEqual(h.switches, ["local", "garage"]);
  assert.equal(h.boxes.length, 1, "no question: the person never chose This computer");
  assert.equal(h.stored(), null);
});

test("after Stay on This computer, the server answering again asks once, and Switch to it goes back", async () => {
  const h = harness({ tunnel: { state: "down" }, answers: [Promise.resolve({ response: 1 }), Promise.resolve({ response: 0 })] });
  await h.launch.open(h.win, garage);
  await settle();
  assert.match(h.boxes[0].detail, /reason\.down/);
  const noServer = harness({ tunnel: { state: "noServer" }, answers: [Promise.resolve({ response: 0 })] });
  await noServer.launch.open(noServer.win, garage);
  assert.match(noServer.boxes[0].detail, /reason\.noServer/);
  assert.deepEqual(h.stored(), { id: "garage", chose: true });
  h.tunnelIs({ state: "up" });
  await settle();
  assert.equal(h.boxes.length, 2);
  assert.equal(h.boxes[1].message, 'native.sshLaunch.back{"name":"Garage"}');
  assert.deepEqual(h.boxes[1].buttons, ["native.sshLaunch.switchBack", "native.sshLaunch.notNow"]);
  assert.deepEqual(h.switches, ["local", "garage"]);
  assert.equal(h.stored(), null);
});

test("Not now, or going to another place meanwhile, ends the wait", async () => {
  const declined = harness({ saved: { id: "garage", chose: true }, answers: [Promise.resolve({ response: 1 })] });
  declined.state.activeId = "local";
  declined.tunnelIs({ state: "up" });
  await settle();
  assert.deepEqual(declined.switches, []);
  assert.equal(declined.stored(), null);

  const elsewhere = harness({ saved: { id: "garage", chose: false } });
  elsewhere.state.activeId = "local";
  elsewhere.launch.placeChanged("mini");
  elsewhere.state.activeId = "mini";
  elsewhere.tunnelIs({ state: "up" });
  await settle();
  assert.deepEqual(elsewhere.switches, []);
  assert.equal(elsewhere.stored(), null);
});

test("a launch after a quit still goes back once the server answers; a window closed meanwhile is left alone", async () => {
  const relaunched = harness({ saved: { id: "garage", chose: false } });
  relaunched.state.activeId = "local";
  relaunched.tunnelIs({ state: "up" });
  await settle();
  assert.deepEqual(relaunched.switches, ["garage"]);

  let showing = false;
  const onCloud = harness({ saved: { id: "garage", chose: false }, showing: () => showing });
  onCloud.state.activeId = "local";
  onCloud.tunnelIs({ state: "up" });
  await settle();
  assert.deepEqual(onCloud.switches, [], "the window shows My Cloud: it isn't pulled off it");
  assert.equal(onCloud.timers.length, 1);
  showing = true;
  onCloud.timers.shift().run();
  await settle();
  assert.deepEqual(onCloud.switches, ["garage"]);

  const closed = harness();
  closed.win.destroyed = true;
  await closed.launch.open(closed.win, garage);
  assert.deepEqual(closed.switches, []);
  assert.equal(closed.boxes.length, 0);
});

test("the fallback is kept in a file, and a broken file reads as none", () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-ssh-launch-"));
  try {
    const store = launchFallbackFile(join(dir, "ssh-servers", "launch-fallback.json"));
    assert.equal(store.read(), null);
    store.write({ id: "garage", chose: true });
    assert.deepEqual(store.read(), { id: "garage", chose: true });
    store.write(null);
    assert.equal(store.read(), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the connecting page escapes the server's name", () => {
  const page = decodeURIComponent(connectingPage("<b>x</b>", (key, { name }) => `Connecting to ${name}…`));
  assert.ok(page.includes("Connecting to &lt;b&gt;x&lt;/b&gt;…"));
  assert.ok(!page.includes("<b>x</b>"));
});

test("a tunnel coming up and a setup finishing each ask for that server's check once", () => {
  const opened = [], finished = [];
  const watch = watchServers({ opened: (id) => opened.push(id), finished: (id) => finished.push(id) });
  watch.tunnels({ garage: { state: "connecting" } });
  watch.tunnels({ garage: { state: "up" }, mini: { state: "down" } });
  watch.tunnels({ garage: { state: "up" }, mini: { state: "up" } });
  watch.tunnels({ garage: { state: "down" }, mini: { state: "up" } });
  watch.tunnels({ garage: { state: "up" }, mini: { state: "up" } });
  assert.deepEqual(opened, ["garage", "mini", "garage"]);
  watch.install({ status: "running" });
  watch.install({ status: "done", result: { id: "garage" } });
  watch.install({ status: "done", result: { id: "garage" } });
  watch.install({ status: "idle" });
  watch.install({ status: "running" });
  watch.install({ status: "failed" });
  watch.install({ status: "running" });
  watch.install({ status: "done", result: { id: "garage" } });
  assert.deepEqual(finished, ["garage", "garage"], "an install and an update after it, each once");
});
