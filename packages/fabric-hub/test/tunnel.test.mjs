import { test } from "node:test";
import assert from "node:assert/strict";
import { createFabricTunnel } from "../src/tunnel-adapter.js";
import { craftIpv4 } from "../src/ipv4.js";

test("NetTunnel-shaped adapter routes LAN and delivers", () => {
  const sent = [];
  const tunnel = createFabricTunnel({
    lanIp: "10.250.0.1",
    send: (pkt) => {
      sent.push(pkt);
      return true;
    },
  });
  assert.equal(tunnel.ipv4, 0x0afa0001);
  assert.equal(tunnel.guestAddress, 0); // rewrite mode by default
  assert.equal(tunnel.routesIPv4(0x0afa0101), true);
  assert.equal(tunnel.routesIPv4(0x08080808), false);
  assert.equal(tunnel.tunnelConfig().guest, "");
  assert.equal(tunnel.tunnelConfig().ipv4, "10.250.0.1");

  let status = 0;
  tunnel.on("status", () => {
    status++;
  });
  tunnel.notifyStatus();
  assert.equal(status, 1);

  let got = null;
  tunnel.onPacket = (ip) => {
    got = ip;
  };
  const pkt = craftIpv4({
    src: "10.250.0.1",
    dst: "10.250.1.1",
    payload: new Uint8Array([1]),
  });
  assert.equal(tunnel.sendPacket(pkt), true);
  assert.equal(sent.length, 1);
  tunnel.deliver(pkt);
  assert.ok(got);
  assert.equal(got.byteLength, pkt.byteLength);
});

test("ownGuestAddress claims lanIp unrewritten", () => {
  const tunnel = createFabricTunnel({
    lanIp: "10.250.0.1",
    ownGuestAddress: true,
    send: () => true,
  });
  assert.equal(tunnel.guestAddress, 0x0afa0001);
  assert.equal(tunnel.config().guest, "10.250.0.1");
});
