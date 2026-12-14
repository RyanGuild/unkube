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

/** Same-origin SharedWorker module (Vite resolves relative to this file). */
const FABRIC_WORKER_URL = new URL(
  "../../fabric-hub/fabric-worker.js",
  import.meta.url,
).href;

/**
 * Stub egress backend: web platform only registers `wisp`. We do not need a
 * live Wisp server for LAN-via-tunnel; unavailable Wisp just marks non-LAN
 * egress offline while eth0 + netTunnel stay up.
 */
const EGRESS_STUB = {
  kind: "net",
  backend: {
    kind: "wisp",
    servers: "wss://127.0.0.1:9",
  },
};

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
  log(
    `FABRIC_CP_ATTACHED lanIp=${client.lanIp} path=${ready.path || client.path} tunnel=${netTunnel}`,
  );

  return {
    client,
    netTunnel,
    lanIp: client.lanIp,
    path: client.path,
    /** Spread into createKernel({ ...kernelNet }) */
    kernelNet: {
      net: EGRESS_STUB,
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
