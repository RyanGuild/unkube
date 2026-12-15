/**
 * Attach Shape B fabric host networking for a browser CP/node guest.
 *
 * Connects to the SharedWorker hub, builds a NetTunnel, and returns the
 * createKernel net + netTunnel options. Worker-mode plumbing of netTunnel
 * needs the Vite transform in vite.config.js (unkernel only auto-wires
 * Tailscale today).
 */

import { FabricClient } from "../../fabric-hub/src/client.js";
import { tunnelForClient } from "../../fabric-hub/src/tunnel-adapter.js";
import {
  REGISTRY_BRIDGE_HOST,
  registryBridgeRoutes,
} from "./registry-bridge.js";

/** Same-origin SharedWorker module (Vite resolves relative to this file). */
const FABRIC_WORKER_URL = new URL(
  "../../fabric-hub/fabric-worker.js",
  import.meta.url,
).href;

/**
 * Stub Wisp + fetchRoutes for registry-proxy.
 * Live Wisp is offline; plain HTTP to `unkube-registry` is answered by the
 * host's fetch() against same-origin `/v2` (Vite → wrangler / CF Worker).
 * @param {{ origin?: string }} [opts]
 */
function egressWithRegistryBridge(opts = {}) {
  const routes = registryBridgeRoutes(opts);
  return {
    kind: "net",
    backend: {
      kind: "wisp",
      servers: "wss://127.0.0.1:9",
      routes,
    },
  };
}

/**
 * @param {{
 *   tabId?: string,
 *   log?: (msg: string) => void,
 *   workerUrl?: string,
 *   preferSab?: boolean,
 * }} [opts]
 */
export async function attachFabricNet(opts = {}) {
  const log = opts.log || ((m) => console.log(`[fabric-net] ${m}`));
  const client = new FabricClient({
    workerUrl: opts.workerUrl || FABRIC_WORKER_URL,
    tabId: opts.tabId || `cp-${crypto.randomUUID()}`,
    preferSab: opts.preferSab !== false,
  });

  log(`connecting fabric hub (${client.workerUrl})…`);
  const ready = await client.connect();
  const netTunnel = tunnelForClient(client);
  const registryOrigin =
    opts.registryOrigin ||
    (typeof location !== "undefined" && location?.origin) ||
    "http://127.0.0.1:5177";
  const net = egressWithRegistryBridge({ origin: registryOrigin });
  log(
    `FABRIC_CP_ATTACHED lanIp=${client.lanIp} path=${ready.path || client.path} tunnel=${netTunnel} registryBridge=${REGISTRY_BRIDGE_HOST}→${registryOrigin}`,
  );

  return {
    client,
    netTunnel,
    lanIp: client.lanIp,
    path: client.path,
    registryBridgeHost: REGISTRY_BRIDGE_HOST,
    registryOrigin,
    /** Spread into createKernel({ ...kernelNet }) */
    kernelNet: {
      net,
      netTunnel,
    },
    close() {
      try {
        netTunnel.close();
      } catch {
        /* ignore */
      }
      client.close();
    },
  };
}
