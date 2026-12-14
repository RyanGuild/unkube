import { Ring, sabOk } from "./ring.js";
import { craftIpv4, parseDestIp, parseSrcIp } from "./ipv4.js";
import { encodeFrame, FrameDecoder } from "./frame.js";

export { sabOk, craftIpv4, parseDestIp, parseSrcIp, encodeFrame, FrameDecoder };

/**
 * Connect to the SharedWorker hub and attach SAB rings or WS-style MessagePort frames.
 */
export class FabricClient {
  /**
   * @param {{ workerUrl?: string, tabId?: string, preferSab?: boolean, wsUrl?: string }} [opts]
   */
  constructor(opts = {}) {
    this.workerUrl = opts.workerUrl || "/fabric-worker.js";
    this.tabId = opts.tabId || crypto.randomUUID();
    this.preferSab = opts.preferSab !== false;
    this.wsUrl = opts.wsUrl || `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/fabric-ws`;
    this.lanIp = null;
    this.path = null;
    this.uplink = null;
    this.downlink = null;
    this.port = null;
    this.ws = null;
    this._waiters = new Map();
    this.onDownlink = null;
  }

  async connect() {
    const worker = new SharedWorker(this.workerUrl, { type: "module", name: "unkube-fabric" });
    this.port = worker.port;
    this.port.start();
    this.port.addEventListener("message", (ev) => this.#onPort(ev.data));

    await this.#waitHub();
    this.port.postMessage({ type: "register", tabId: this.tabId });
    const reg = await this.#wait("registered");
    this.tabId = reg.tabId;
    this.lanIp = reg.lanIp;

    // Chromium SharedWorkerGlobalScope is not crossOriginIsolated — SAB attach
    // fails. Hub demux uses MessagePort frames (same codec as WS). SAB rings are
    // proven via Dedicated Worker in sab-smoke.html / sab-echo-worker.js.
    this.port.postMessage({ type: "attach-ws" });
    const ready = await this.#wait("ready");
    if (!this.preferSab) {
      await this.#connectWs();
      this.path = "ws";
    } else {
      this.path = "port";
    }
    return { ...ready, path: this.path };
  }

  async #connectWs() {
    this.ws = new WebSocket(this.wsUrl);
    this.ws.binaryType = "arraybuffer";
    const decoder = new FrameDecoder();
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error("ws open failed"));
    });
    // Identify to relay
    this.ws.send(
      JSON.stringify({ type: "hello", tabId: this.tabId, lanIp: this.lanIp }),
    );
    this.ws.onmessage = (ev) => {
      if (typeof ev.data === "string") return;
      const frames = decoder.push(ev.data);
      for (const pkt of frames) {
        // Deliver to hub demux via port (relay already may demux — dual path:
        // for v0, relay demuxes by dest IP among WS clients; also notify local)
        if (this.onDownlink) this.onDownlink(pkt);
      }
    };
  }

  #waitHub() {
    return new Promise((resolve) => {
      const onMsg = (ev) => {
        if (ev.data?.type === "hello-hub") {
          this.port.removeEventListener("message", onMsg);
          resolve(ev.data);
        }
      };
      this.port.addEventListener("message", onMsg);
    });
  }

  #wait(type) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting ${type}`)), 5000);
      this._waiters.set(type, {
        resolve: (v) => {
          clearTimeout(t);
          resolve(v);
        },
        reject,
      });
    });
  }

  #onPort(msg) {
    if (!msg) return;
    if (msg.type === "error") {
      console.error("[fabric]", msg.error);
      // Reject any pending waiters so callers don't hang for 5s.
      for (const [type, w] of this._waiters) {
        if (type === "ready" || type === "registered" || type === "ping-sab-done") {
          this._waiters.delete(type);
          w.reject(new Error(msg.error));
        }
      }
      return;
    }
    if (msg.type === "downlink-frame") {
      const pkt =
        msg.packet instanceof Uint8Array
          ? msg.packet
          : new Uint8Array(msg.packet);
      if (this.onDownlink) this.onDownlink(pkt);
    }
    const w = this._waiters.get(msg.type);
    if (w) {
      this._waiters.delete(msg.type);
      w.resolve(msg);
    }
  }

  /** Send raw IPv4 packet toward the fabric. */
  sendPacket(packet) {
    if (this.path === "sab" && this.uplink) {
      const ok = this.uplink.tryPush(packet);
      this.port.postMessage({ type: "kick" });
      return ok;
    }
    if (this.path === "ws" && this.ws && this.ws.readyState === WebSocket.OPEN) {
      // M3: same length-prefixed framing over the WS relay (no MessagePort duplicate).
      this.ws.send(encodeFrame(packet));
      return true;
    }
    // Default hub path: MessagePort framed packets (SharedWorker demux without SAB).
    const copy = packet.slice();
    this.port.postMessage({ type: "uplink-frame", packet: copy }, [copy.buffer]);
    return true;
  }

  /** Poll downlink ring (SAB). */
  pollDownlink(max = 32) {
    if (!this.downlink) return [];
    const out = new Uint8Array(65535);
    const frames = [];
    for (let i = 0; i < max; i++) {
      const n = this.downlink.tryPop(out);
      if (n == null) break;
      frames.push(out.subarray(0, n).slice());
    }
    return frames;
  }

  async pingSabEcho(payload) {
    if (!this.uplink) throw new Error("no sab uplink");
    this.uplink.tryPush(payload);
    this.port.postMessage({ type: "ping-sab", echoBack: "hub-hello" });
    return this.#wait("ping-sab-done");
  }

  close() {
    try {
      this.port?.postMessage({ type: "goodbye" });
    } catch {
      /* ignore */
    }
    this.ws?.close();
  }
}
