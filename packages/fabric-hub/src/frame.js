/**
 * Length-prefixed IPv4 framing shared by SAB rings and WS fallback.
 * Wire: u32 LE length + payload bytes (same as fabric-rings LAYOUT.md).
 */

export function encodeFrame(payload) {
  const len = payload.byteLength;
  const out = new Uint8Array(4 + len);
  new DataView(out.buffer).setUint32(0, len, true);
  out.set(payload, 4);
  return out;
}

/**
 * Incremental decoder for WS binary streams.
 */
export class FrameDecoder {
  constructor() {
    this._buf = new Uint8Array(0);
  }

  /** @param {ArrayBuffer|Uint8Array} chunk */
  push(chunk) {
    const add = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
    const merged = new Uint8Array(this._buf.length + add.length);
    merged.set(this._buf);
    merged.set(add, this._buf.length);
    this._buf = merged;
    const frames = [];
    while (this._buf.length >= 4) {
      const len = new DataView(
        this._buf.buffer,
        this._buf.byteOffset,
        this._buf.byteLength,
      ).getUint32(0, true);
      if (this._buf.length < 4 + len) break;
      frames.push(this._buf.subarray(4, 4 + len).slice());
      this._buf = this._buf.subarray(4 + len);
    }
    return frames;
  }
}
