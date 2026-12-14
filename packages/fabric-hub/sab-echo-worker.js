/**
 * Dedicated Worker SAB echo (M1). Dedicated workers inherit the page's
 * cross-origin isolation; SharedWorker often cannot accept SAB.
 */
import { Ring } from "./src/ring.js";

self.onmessage = (ev) => {
  const msg = ev.data;
  if (msg?.type === "echo") {
    try {
      const uplink = new Ring(msg.uplink);
      const downlink = new Ring(msg.downlink);
      const out = new Uint8Array(65535);
      const popped = [];
      for (;;) {
        const n = uplink.tryPop(out);
        if (n == null) break;
        const frame = out.subarray(0, n).slice();
        popped.push(frame.byteLength);
        downlink.tryPush(frame);
      }
      if (msg.echoBack) {
        downlink.tryPush(new TextEncoder().encode(msg.echoBack));
      }
      self.postMessage({
        type: "echo-done",
        popped,
        drops: uplink.drops(),
        downDrops: downlink.drops(),
      });
    } catch (err) {
      self.postMessage({ type: "error", error: String(err?.message || err) });
    }
  }
};

self.postMessage({ type: "ready" });
