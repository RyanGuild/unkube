import { test } from "node:test";
import assert from "node:assert/strict";
import { Ring } from "../src/ring.js";
import { CONTROL_SIZE, MAGIC, VERSION } from "../src/layout.js";

test("push/pop one frame", () => {
  const ring = Ring.allocate(256);
  assert.equal(ring.tryPush(new TextEncoder().encode("hello")), true);
  const out = new Uint8Array(64);
  const n = ring.tryPop(out);
  assert.equal(n, 5);
  assert.equal(new TextDecoder().decode(out.subarray(0, 5)), "hello");
  assert.equal(ring.drops(), 0);
});

test("wrap-around", () => {
  const ring = Ring.allocate(64);
  for (let i = 0; i < 3; i++) {
    assert.equal(ring.tryPush(Uint8Array.from({ length: 10 }, () => i)), true);
  }
  const out = new Uint8Array(32);
  assert.equal(ring.tryPop(out), 10);
  assert.equal(ring.tryPush(new Uint8Array(20).fill(0xab)), true);
  let pops = 0;
  while (ring.tryPop(out) != null) pops++;
  assert.ok(pops >= 2);
});

test("oversize reject", () => {
  const ring = Ring.allocate(64);
  assert.equal(ring.tryPush(new Uint8Array(100)), false);
  assert.equal(ring.drops(), 1);
  assert.equal(ring.tryPop(new Uint8Array(8)), null);
});

test("full ring drops", () => {
  const ring = Ring.allocate(32);
  assert.equal(ring.tryPush(new Uint8Array([1, 2, 3, 4])), true);
  assert.equal(ring.tryPush(new Uint8Array([5, 6, 7, 8])), true);
  assert.equal(ring.tryPush(new Uint8Array([9, 10, 11, 12])), true);
  assert.equal(ring.tryPush(new Uint8Array([13, 14, 15, 16])), false);
  assert.equal(ring.drops(), 1);
});

test("magic mismatch", () => {
  const buf = new SharedArrayBuffer(CONTROL_SIZE + 64);
  const view = new DataView(buf);
  view.setUint32(0, MAGIC ^ 1, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, 1, true);
  view.setUint32(8, 64, true);
  assert.throws(() => new Ring(buf), /magic/);
});
