import { test } from "node:test";
import assert from "node:assert/strict";
import { FabricDemux } from "../src/demux.js";
import { Ring } from "../src/ring.js";
import { craftIpv4 } from "../src/ipv4.js";

test("A→B known dest IP", () => {
  const demux = new FabricDemux();
  const aUp = Ring.allocate(4096);
  const aDown = Ring.allocate(4096);
  const bUp = Ring.allocate(4096);
  const bDown = Ring.allocate(4096);
  const aIp = demux.assignIp();
  const bIp = demux.assignIp();
  demux.register({ tabId: "a", lanIp: aIp, uplink: aUp, downlink: aDown });
  demux.register({ tabId: "b", lanIp: bIp, uplink: bUp, downlink: bDown });

  const pkt = craftIpv4({
    src: aIp,
    dst: bIp,
    payload: new TextEncoder().encode("hi"),
  });
  assert.equal(aUp.tryPush(pkt), true);
  demux.poll();
  const out = new Uint8Array(256);
  const n = bDown.tryPop(out);
  assert.ok(n != null);
  assert.equal(new TextDecoder().decode(out.subarray(20, n)), "hi");
  assert.equal(demux.counters.routed, 1);
});

test("unknown dest drops", () => {
  const demux = new FabricDemux();
  const aUp = Ring.allocate(4096);
  const aDown = Ring.allocate(4096);
  const aIp = demux.assignIp();
  demux.register({ tabId: "a", lanIp: aIp, uplink: aUp, downlink: aDown });
  const pkt = craftIpv4({ src: aIp, dst: "10.250.9.9", payload: new Uint8Array([1]) });
  aUp.tryPush(pkt);
  demux.poll();
  assert.equal(demux.counters.unknownDest, 1);
  assert.equal(demux.counters.routed, 0);
});

test("unregister removes route", () => {
  const demux = new FabricDemux();
  const aIp = demux.assignIp();
  const bIp = demux.assignIp();
  demux.register({
    tabId: "a",
    lanIp: aIp,
    uplink: Ring.allocate(1024),
    downlink: Ring.allocate(1024),
  });
  demux.register({
    tabId: "b",
    lanIp: bIp,
    uplink: Ring.allocate(1024),
    downlink: Ring.allocate(1024),
  });
  demux.unregister("b");
  const pkt = craftIpv4({ src: aIp, dst: bIp, payload: new Uint8Array([1]) });
  demux.nodes.get("a").uplink.tryPush(pkt);
  demux.poll();
  assert.equal(demux.counters.unknownDest, 1);
});
