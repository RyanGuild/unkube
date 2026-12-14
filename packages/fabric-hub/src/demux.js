import { parseDestIp } from "./ipv4.js";

/**
 * JS L3 demux: poll uplink rings, route by IPv4 dest to downlink.
 * Also supports WS sinks with the same frame payload (raw IPv4).
 */
export class FabricDemux {
  constructor() {
    /** @type {Map<string, NodeEntry>} */
    this.nodes = new Map(); // tabId -> entry
    /** @type {Map<string, string>} */
    this.ipOwner = new Map(); // lanIp -> tabId
    this.counters = {
      routed: 0,
      unknownDest: 0,
      downlinkFull: 0,
    };
    this._nextHost = 1; // 10.250.0.1, 10.250.1.1, ...
    this._running = false;
    this._timer = null;
  }

  /** @returns {string} assigned LAN IP */
  assignIp() {
    // v0: 10.250.<n>.1 under 10.250.0.0/16
    const n = this._nextHost++;
    const third = (n - 1) & 0xff;
    return `10.250.${third}.1`;
  }

  /**
   * @param {{ tabId: string, lanIp: string, uplink?: import('./ring.js').Ring, downlink?: import('./ring.js').Ring, wsSend?: (pkt: Uint8Array) => void, port?: MessagePort }} entry
   */
  register(entry) {
    const prev = this.nodes.get(entry.tabId);
    if (prev?.lanIp) this.ipOwner.delete(prev.lanIp);
    this.nodes.set(entry.tabId, entry);
    this.ipOwner.set(entry.lanIp, entry.tabId);
  }

  unregister(tabId) {
    const e = this.nodes.get(tabId);
    if (!e) return;
    this.ipOwner.delete(e.lanIp);
    this.nodes.delete(tabId);
  }

  /** Route one IPv4 packet to the owner of dest IP. */
  routePacket(packet, fromTabId) {
    const dest = parseDestIp(packet);
    if (!dest) {
      this.counters.unknownDest++;
      return false;
    }
    const ownerId = this.ipOwner.get(dest);
    if (!ownerId || ownerId === fromTabId) {
      // unknown or hairpin — drop in v0 (no flood)
      if (!ownerId) this.counters.unknownDest++;
      return false;
    }
    const owner = this.nodes.get(ownerId);
    if (!owner) {
      this.counters.unknownDest++;
      return false;
    }
    if (owner.downlink) {
      if (!owner.downlink.tryPush(packet)) {
        this.counters.downlinkFull++;
        return false;
      }
      owner.port?.postMessage({ type: "kick", dir: "downlink" });
      this.counters.routed++;
      return true;
    }
    if (owner.wsSend) {
      owner.wsSend(packet);
      this.counters.routed++;
      return true;
    }
    this.counters.unknownDest++;
    return false;
  }

  /** Poll all uplink rings once. */
  poll() {
    for (const [tabId, node] of this.nodes) {
      if (!node.uplink) continue;
      const out = new Uint8Array(65535);
      for (;;) {
        const n = node.uplink.tryPop(out);
        if (n == null) break;
        this.routePacket(out.subarray(0, n).slice(), tabId);
      }
    }
  }

  start(intervalMs = 2) {
    if (this._running) return;
    this._running = true;
    const tick = () => {
      if (!this._running) return;
      this.poll();
      this._timer = setTimeout(tick, intervalMs);
    };
    tick();
  }

  stop() {
    this._running = false;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
  }
}

/**
 * @typedef {{ tabId: string, lanIp: string, uplink?: any, downlink?: any, wsSend?: Function, port?: MessagePort, state?: string }} NodeEntry
 */
