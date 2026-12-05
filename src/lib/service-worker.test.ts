// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyServiceWorkerSwitch, serviceWorkerAllowed, startServiceWorker, type ServiceWorkerContext } from "./service-worker";

const browser: ServiceWorkerContext = { dev: false, secure: true, supported: true, desktop: false, switchedOff: false };

describe("serviceWorkerAllowed", () => {
  it("allows a built app in a secure plain browser", () => {
    expect(serviceWorkerAllowed(browser)).toBe(true);
  });

  it("refuses the dev server, an insecure page, the desktop window, a browser without workers and a server that switched it off", () => {
    expect(serviceWorkerAllowed({ ...browser, dev: true })).toBe(false);
    expect(serviceWorkerAllowed({ ...browser, secure: false })).toBe(false);
    expect(serviceWorkerAllowed({ ...browser, desktop: true })).toBe(false);
    expect(serviceWorkerAllowed({ ...browser, supported: false })).toBe(false);
    expect(serviceWorkerAllowed({ ...browser, switchedOff: true })).toBe(false);
  });
});

function fakeWorkers() {
  const unregister = vi.fn(async () => true);
  const serviceWorker = { register: vi.fn(async () => ({})), getRegistrations: vi.fn(async () => [{ unregister }]) };
  Object.defineProperty(navigator, "serviceWorker", { value: serviceWorker, configurable: true });
  const deleted: string[] = [];
  vi.stubGlobal("caches", { keys: async () => ["omb-sw-1", "other"], delete: async (name: string) => (deleted.push(name), true) });
  return { serviceWorker, unregister, deleted };
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the server's switch", () => {
  it("off unregisters the worker, drops its caches and keeps later loads from registering", async () => {
    const { serviceWorker, unregister, deleted } = fakeWorkers();
    applyServiceWorkerSwitch(false);
    await vi.waitFor(() => expect(deleted).toEqual(["omb-sw-1"]));
    expect(unregister).toHaveBeenCalled();
    startServiceWorker();
    expect(serviceWorker.register).not.toHaveBeenCalled();
  });

  it("on lifts the switch; unknown leaves it be", () => {
    fakeWorkers();
    localStorage.setItem("omb-service-worker-off", "1");
    applyServiceWorkerSwitch(undefined);
    expect(localStorage.getItem("omb-service-worker-off")).toBe("1");
    applyServiceWorkerSwitch(true);
    expect(localStorage.getItem("omb-service-worker-off")).toBeNull();
  });

  it("never registers from the dev server", () => {
    const { serviceWorker } = fakeWorkers();
    startServiceWorker();
    expect(serviceWorker.register).not.toHaveBeenCalled();
  });
});
