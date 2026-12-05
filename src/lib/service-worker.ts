const SCRIPT = "/sw.js";
const OFF_KEY = "omb-service-worker-off";
const CACHE_PREFIX = "omb-sw-";

export interface ServiceWorkerContext {
  dev: boolean;
  secure: boolean;
  supported: boolean;
  desktop: boolean;
  switchedOff: boolean;
}

/** Only a built app in a plain browser: never the desktop window, the dev server or an insecure page. */
export function serviceWorkerAllowed(context: ServiceWorkerContext): boolean {
  return !context.dev && context.secure && context.supported && !context.desktop && !context.switchedOff;
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function currentContext(): ServiceWorkerContext {
  return {
    dev: import.meta.env.DEV,
    secure: window.isSecureContext === true,
    supported: "serviceWorker" in navigator,
    desktop: Boolean(window.ogb) || /\bElectron\//.test(navigator.userAgent),
    switchedOff: storage()?.getItem(OFF_KEY) === "1",
  };
}

async function removeServiceWorkers(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
  if (typeof caches === "undefined") return;
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => caches.delete(name)));
}

/** Registers /sw.js once the page has loaded; any failure leaves the app as it would be without one. */
export function startServiceWorker(): void {
  const context = currentContext();
  if (!serviceWorkerAllowed(context)) {
    if (context.switchedOff && context.supported) void removeServiceWorkers().catch(() => undefined);
    return;
  }
  const register = () => void navigator.serviceWorker.register(SCRIPT, { scope: "/" }).catch(() => undefined);
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

/** The server's switch (features.serviceWorker, off with OMB_DISABLE_SW=1): off unregisters now and on every later load. */
export function applyServiceWorkerSwitch(enabled: boolean | undefined): void {
  if (enabled === undefined) return;
  if (enabled) {
    storage()?.removeItem(OFF_KEY);
    return;
  }
  storage()?.setItem(OFF_KEY, "1");
  void removeServiceWorkers().catch(() => undefined);
}
