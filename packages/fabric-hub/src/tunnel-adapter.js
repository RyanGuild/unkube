/**
 * Host-side Shape B adapter: unkernel NetTunnel ↔ fabric rings/WS.
 *
 * Uses unkernel's public `NetTunnel` interface (`sendPacket` / `onPacket` /
 * `routesIPv4`), same shape as `RemoteTunnel` in unkernel@0.3.0.
 */

import { ipToInt, intToIp } from "./ipv4.js";

/**
 * @param {{ lanIp: string, claims?: string[], routes?: string[], send: (pkt: Uint8Array) => boolean, mtu?: number }} opts
 */
export function createFabricTunnel(opts) {
  const lanIp = opts.lanIp;
  const ipv4 = ipToInt(lanIp);
  const mtu = opts.mtu ?? 1280;
  const claims = opts.claims || ["10.250.0.0/16"];
  const routes = opts.routes || ["10.250.0.0/16"];

  /** @type {((ip: Uint8Array) => void) | null} */
  let onPacket = null;

  return {
    get ipv4() {
      return ipv4;
    },
    get guestAddress() {
      return ipv4;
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
    guestReset() {},
    deliver(packets) {
      const list = Array.isArray(packets) ? packets : [packets];
      for (const p of list) {
        if (onPacket) onPacket(p instanceof Uint8Array ? p : new Uint8Array(p));
      }
    },
    close() {},
    config() {
      return {
        ipv4: lanIp,
        claims,
        routes,
        names: {},
        suffixes: [],
        known: true,
        guest: lanIp,
        mtu,
      };
    },
    toString() {
      return `FabricTunnel(${lanIp}/${intToIp(ipv4)})`;
    },
  };
}

/**
 * Create a tunnel bound to an already-connected FabricClient.
 * @param {import('./client.js').FabricClient} client
 */
export function tunnelForClient(client) {
  const tunnel = createFabricTunnel({
    lanIp: client.lanIp,
    send: (pkt) => client.sendPacket(pkt),
  });
  client.onDownlink = (pkt) => tunnel.deliver(pkt);
  return tunnel;
}
