import { join } from "node:path";

import type { AlertInput, AlertsChangedFrame } from "../../shared/alerts.ts";
import { createAlertIngest, createAlertRoutes, receiveAlert } from "./routes.ts";
import { ALERTS_FILE, openAlertStore } from "./store.ts";

export interface AlertsHostDeps {
  dataDir: string;
  broadcast: (frame: AlertsChangedFrame, options: { adminOnly: true }) => void;
  ingestToken?: () => string | undefined;
}

export function createAlertsHost(deps: AlertsHostDeps) {
  const store = openAlertStore(join(deps.dataDir, ALERTS_FILE));
  const routeDeps = { store, announce: (frame: AlertsChangedFrame) => deps.broadcast(frame, { adminOnly: true }) };
  return {
    store,
    receive: (input: Required<AlertInput>) => receiveAlert(routeDeps, input),
    routes: createAlertRoutes(routeDeps),
    ingest: createAlertIngest({ ...routeDeps, token: deps.ingestToken ?? (() => process.env.OMB_ALERTS_INGEST_TOKEN) }),
  };
}
