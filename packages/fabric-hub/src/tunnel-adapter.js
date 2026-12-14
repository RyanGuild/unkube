/**
 * Host-side Shape B adapter: unkernel NetTunnel ↔ fabric rings/WS.
 *
 * Matches unkernel's `NetTunnel` plus the `tunnelConfig()` / `on("status")`
 * surface that WorkerKernel.attachTailscale uses to drive RemoteTunnel in the
 * kernel worker (same path Tailscale uses).
 */

import { ipToInt, intToIp } from "./ipv4.js";

/**
 * @param {{
 *   lanIp: string,
 *   claims?: string[],
 *   routes?: string[],
 *   send: (pkt: Uint8Array) => boolean,
 *   mtu?: number,
 *   ownGuestAddress?: boolean,
 * }} opts
 * ownGuestAddress: when true, guest owns lanIp unrewritten (needs guest iface
 * config). Default false = rewrite 10.0.2.15 ↔ lanIp via NetStack.
 */
export function createFabricTunnel(opts) {
  const lanIp = opts.lanIp;
  const ipv4 = ipToInt(lanIp);
  const mtu = opts.mtu ?? 1280;
  const claims = opts.claims || ["10.250.0.0/16"];
  const routes = opts.routes || ["10.250.0.0/16"];
  const ownGuest = opts.ownGuestAddress === true;

  /** @type {((ip: Uint8Array) => void) | null} */
  let onPacket = null;
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(payload);
      } catch {
        /* ignore listener errors */
      }
    }
  }

  const tunnel = {
    get ipv4() {
      return ipv4;
    },
    get guestAddress() {
      return ownGuest ? ipv4 : 0;
    },
    get mtu() {
      return mtu;
    },
    get onPacket() {
      return onPacket;
    },
    set onPacket(fn) {
      onPacket = fn;
    },
    routesIPv4(dst) {
      // 10.250.0.0/16
      return ((dst >>> 16) & 0xffff) === 0x0afa;
    },
    sendPacket(ip) {
      const copy = ip instanceof Uint8Array ? ip.slice() : new Uint8Array(ip);
      return opts.send(copy);
    },
    resolve() {
      return undefined;
    },
    guestReset() {
      emit("status");
    },
    deliver(packets) {
      const list = Array.isArray(packets) ? packets : [packets];
      for (const p of list) {
        if (onPacket) onPacket(p instanceof Uint8Array ? p : new Uint8Array(p));
      }
    },
    close() {
      listeners.clear();
      onPacket = null;
    },
    /** NetTunnelConfig for RemoteTunnel / worker boot. */
    config() {
      return {
        ipv4: lanIp,
        claims: claims.slice(),
        routes: routes.slice(),
        names: {},
        suffixes: [],
        known: true,
        // Rewrite mode (guest ""): NetStack maps 10.0.2.15 ↔ lanIp.
        // Address mode (guest lanIp): guest must configure that IP itself.
        guest: ownGuest ? lanIp : "",
        mtu,
      };
    },
    /** Alias used by WorkerKernel.attachTailscale. */
    tunnelConfig() {
      return tunnel.config();
    },
    /**
     * Minimal EventEmitter for attachTailscale (listens for "status" to
     * re-push tunnel-config when routes change).
     * @param {string} event
     * @param {Function} fn
     */
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return tunnel;
    },
    off(event, fn) {
      listeners.get(event)?.delete(fn);
      return tunnel;
    },
    /** Notify owner that config should be re-pushed to the worker. */
    notifyStatus() {
      emit("status");
    },
    toString() {
      return `FabricTunnel(${lanIp}${ownGuest ? "" : "/rewrite"})`;
    },
  };

  return tunnel;
}

/**
 * Create a tunnel bound to an already-connected FabricClient.
 * @param {import('./client.js').FabricClient} client
 * @param {{ ownGuestAddress?: boolean }} [opts]
 */
export function tunnelForClient(client, opts = {}) {
  const tunnel = createFabricTunnel({
    lanIp: client.lanIp,
    send: (pkt) => client.sendPacket(pkt),
    ownGuestAddress: opts.ownGuestAddress,
  });
  client.onDownlink = (pkt) => tunnel.deliver(pkt);
  return tunnel;
}
