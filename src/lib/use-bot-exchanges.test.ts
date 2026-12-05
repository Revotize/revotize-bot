// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { newChatThreadId } from "@/state/new-chat";
import { jobThread, useBotExchanges, useEarlierExchange } from "./use-bot-exchanges";

afterEach(() => vi.unstubAllGlobals());

async function render(threadId: string) {
  const fetch = vi.fn((_path: string) => new Promise<Response>(() => {}));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const Probe = () => {
    useBotExchanges(threadId, 5, true);
    useEarlierExchange(threadId, "handoff", 1, false);
    return null;
  };
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
  await act(async () => root.unmount());
  return fetch.mock.calls.map(([path]) => String(path));
}

it("never reads the job of a blank new chat's thread, which the server does not have yet", async () => {
  expect(jobThread(newChatThreadId("bot"))).toBeUndefined();
  expect(await render(newChatThreadId("bot"))).toEqual([]);
});

it("reads the job of a real thread", async () => {
  expect(jobThread("thread-1")).toBe("thread-1");
  const paths = await render("thread-1");
  expect(paths.some((path) => path.startsWith("/api/threads/thread-1/job?since=5"))).toBe(true);
});
