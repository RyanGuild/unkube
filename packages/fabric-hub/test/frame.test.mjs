import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeFrame, FrameDecoder } from "../src/frame.js";

test("encode/decode length-prefixed frames", () => {
  const a = new Uint8Array([1, 2, 3]);
  const b = new Uint8Array([9, 8]);
  const stream = new Uint8Array([...encodeFrame(a), ...encodeFrame(b)]);
  const dec = new FrameDecoder();
  const frames = dec.push(stream);
  assert.equal(frames.length, 2);
  assert.deepEqual([...frames[0]], [1, 2, 3]);
  assert.deepEqual([...frames[1]], [9, 8]);
});

test("partial frames wait", () => {
  const full = encodeFrame(new Uint8Array([7, 7, 7]));
  const dec = new FrameDecoder();
  assert.equal(dec.push(full.subarray(0, 2)).length, 0);
  assert.equal(dec.push(full.subarray(2)).length, 1);
});
