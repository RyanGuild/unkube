/**
 * SharedWorker fabric hub — registry + JS demux over SAB rings (or WS kicks).
 * Control messages over MessagePort only; never BroadcastChannel for payloads.
 */

import { FabricDemux } from "./src/demux.js";
import { Ring } from "./src/ring.js";

const demux = new FabricDemux();
demux.start(2);

/** @type {Map<MessagePort, string>} */
const portToTab = new Map();

self.onconnect = (e) => {
  const port = e.ports[0];
  port.start();
  port.onmessage = (ev) => onMessage(port, ev.data);
  port.onmessageerror = (ev) => {
    port.postMessage({
      type: "error",
      error: `messageerror (often SharedArrayBuffer rejected by SharedWorker): ${String(ev)}`,
    });
  };
  port.postMessage({
    type: "hello-hub",
    markers: ["FABRIC_HUB_UP"],
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    sab: typeof SharedArrayBuffer === "function",
  });
};

function onMessage(port, msg) {
  if (!msg || typeof msg !== "object") return;
  switch (msg.type) {
    case "register": {
      const tabId = String(msg.tabId || crypto.randomUUID());
      const lanIp = demux.assignIp();
      demux.register({
        tabId,
        lanIp,
        port,
        state: "registered",
      });
      portToTab.set(port, tabId);
      port.postMessage({ type: "registered", tabId, lanIp, cidr: "10.250.0.0/16" });
      break;
    }
    case "attach-rings": {
      const tabId = portToTab.get(port);
      if (!tabId) {
        port.postMessage({ type: "error", error: "register first" });
        return;
      }
      try {
        const uplink = new Ring(msg.uplink); // tab → hub
        const downlink = new Ring(msg.downlink); // hub → tab
        const entry = demux.nodes.get(tabId);
        demux.register({
          ...entry,
          tabId,
          lanIp: entry.lanIp,
          uplink,
          downlink,
          port,
          state: "ready",
        });
        port.postMessage({ type: "ready", tabId, lanIp: entry.lanIp, path: "sab" });
      } catch (err) {
        port.postMessage({ type: "error", error: String(err?.message || err) });
      }
      break;
    }
    case "attach-ws": {
      // Tab will send/receive frames via MessagePort {type:'ws-frame'}; hub demuxes.
      const tabId = portToTab.get(port);
      if (!tabId) {
        port.postMessage({ type: "error", error: "register first" });
        return;
      }
      const entry = demux.nodes.get(tabId);
      demux.register({
        ...entry,
        tabId,
        lanIp: entry.lanIp,
        port,
        state: "ready",
        wsSend: (pkt) => {
          const copy = pkt.slice();
          port.postMessage(
            { type: "downlink-frame", packet: copy },
            [copy.buffer],
          );
        },
      });
      port.postMessage({ type: "ready", tabId, lanIp: entry.lanIp, path: "ws" });
      break;
    }
    case "uplink-frame": {
      // WS / MessagePort packet path (same IPv4 payload as SAB frames)
      const tabId = portToTab.get(port);
      if (!tabId) return;
      const packet =
        msg.packet instanceof Uint8Array
          ? msg.packet
          : new Uint8Array(msg.packet);
      demux.routePacket(packet, tabId);
      break;
    }
    case "kick": {
      demux.poll();
      break;
    }
    case "ping-sab": {
      // M1 smoke: hub reads uplink, echoes to downlink
      const tabId = portToTab.get(port);
      const entry = tabId && demux.nodes.get(tabId);
      if (!entry?.uplink || !entry?.downlink) {
        port.postMessage({ type: "error", error: "rings not attached" });
        return;
      }
      const out = new Uint8Array(65535);
      const results = [];
      for (;;) {
        const n = entry.uplink.tryPop(out);
        if (n == null) break;
        const frame = out.subarray(0, n).slice();
        results.push(frame.byteLength);
        entry.downlink.tryPush(frame);
      }
      // Also push a hub→page marker frame if requested
      if (msg.echoBack) {
        const marker = new TextEncoder().encode(msg.echoBack);
        entry.downlink.tryPush(marker);
      }
      port.postMessage({
        type: "ping-sab-done",
        popped: results,
        drops: entry.uplink.drops(),
        downDrops: entry.downlink.drops(),
      });
      break;
    }
    case "stats": {
      port.postMessage({ type: "stats", counters: demux.counters, nodes: [...demux.ipOwner.entries()] });
      break;
    }
    case "goodbye": {
      const tabId = portToTab.get(port);
      if (tabId) demux.unregister(tabId);
      portToTab.delete(port);
      break;
    }
    default:
      port.postMessage({ type: "error", error: `unknown ${msg.type}` });
  }
}
