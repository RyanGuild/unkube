/**
 * JS Atomics SPSC ring matching packages/fabric-rings/LAYOUT.md.
 * Used for SharedArrayBuffer across page ↔ SharedWorker (wasm linear memory
 * is not shared across browsing contexts; both sides still load the wasm
 * module for magic/version checks and same-context smoke).
 */

import {
  CONTROL_SIZE,
  FLAG_INITIALIZED,
  isPowerOfTwo,
  LEN_SIZE,
  MAGIC,
  MAX_FRAME_PAYLOAD,
  OFF_CAPACITY,
  OFF_DROPS,
  OFF_FLAGS,
  OFF_GENERATION,
  OFF_HEAD,
  OFF_MAGIC,
  OFF_OVERRUNS,
  OFF_TAIL,
  OFF_VERSION,
  VERSION,
} from "./layout.js";

function u16(view, off) {
  return view.getUint16(off, true);
}

function u32(view, off) {
  return view.getUint32(off, true);
}

function setU16(view, off, v) {
  view.setUint16(off, v, true);
}

function setU32(view, off, v) {
  view.setUint32(off, v, true);
}

export class RingError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export class Ring {
  /**
   * @param {SharedArrayBuffer|ArrayBuffer} buffer
   * @param {{ init?: boolean, capacity?: number }} [opts]
   */
  constructor(buffer, opts = {}) {
    this.buffer = buffer;
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    // Int32Array view for Atomics (byteOffset 0, covers control + payload).
    if (buffer.byteLength % 4 !== 0) {
      throw new RingError("align", "buffer length must be multiple of 4");
    }
    this.i32 = new Int32Array(buffer);
    if (opts.init) {
      this.#init(opts.capacity);
    } else {
      this.#attach();
    }
  }

  static allocate(capacity) {
    if (!isPowerOfTwo(capacity) || capacity < 8) {
      throw new RingError("capacity", "capacity must be power of two >= 8");
    }
    const sab = new SharedArrayBuffer(CONTROL_SIZE + capacity);
    return new Ring(sab, { init: true, capacity });
  }

  #init(capacity) {
    if (!isPowerOfTwo(capacity) || capacity < 8) {
      throw new RingError("capacity", "capacity must be power of two >= 8");
    }
    if (this.buffer.byteLength < CONTROL_SIZE + capacity) {
      throw new RingError("size", "buffer too small");
    }
    this.bytes.fill(0, 0, CONTROL_SIZE + capacity);
    setU32(this.view, OFF_MAGIC, MAGIC);
    setU16(this.view, OFF_VERSION, VERSION);
    setU16(this.view, OFF_FLAGS, FLAG_INITIALIZED);
    setU32(this.view, OFF_CAPACITY, capacity);
    this.capacity = capacity;
    this.mask = capacity - 1;
  }

  #attach() {
    if (this.buffer.byteLength < CONTROL_SIZE) {
      throw new RingError("size", "buffer too small");
    }
    if (u32(this.view, OFF_MAGIC) !== MAGIC) {
      throw new RingError("magic", "bad magic");
    }
    if (u16(this.view, OFF_VERSION) !== VERSION) {
      throw new RingError("version", "bad version");
    }
    if ((u16(this.view, OFF_FLAGS) & FLAG_INITIALIZED) === 0) {
      throw new RingError("init", "not initialized");
    }
    const capacity = u32(this.view, OFF_CAPACITY);
    if (!isPowerOfTwo(capacity)) {
      throw new RingError("capacity", "bad capacity");
    }
    if (this.buffer.byteLength < CONTROL_SIZE + capacity) {
      throw new RingError("size", "buffer too small for capacity");
    }
    this.capacity = capacity;
    this.mask = capacity - 1;
  }

  #atomIndex(byteOff) {
    return byteOff >> 2;
  }

  loadHead() {
    return Atomics.load(this.i32, this.#atomIndex(OFF_HEAD)) >>> 0;
  }

  loadTail() {
    return Atomics.load(this.i32, this.#atomIndex(OFF_TAIL)) >>> 0;
  }

  drops() {
    return Atomics.load(this.i32, this.#atomIndex(OFF_DROPS)) >>> 0;
  }

  bumpDrops() {
    Atomics.add(this.i32, this.#atomIndex(OFF_DROPS), 1);
  }

  availableWrite() {
    const head = this.loadHead();
    const tail = this.loadTail();
    return (tail - head - 1) & this.mask;
  }

  availableRead() {
    const head = this.loadHead();
    const tail = this.loadTail();
    return (head - tail) & this.mask;
  }

  #writeBytes(offset, data) {
    const cap = this.capacity;
    const base = CONTROL_SIZE;
    let remaining = data;
    let off = offset;
    while (remaining.length > 0) {
      const o = off % cap;
      const space = cap - o;
      const n = Math.min(remaining.length, space);
      this.bytes.set(remaining.subarray(0, n), base + o);
      remaining = remaining.subarray(n);
      off = (off + n) >>> 0;
    }
  }

  #readBytes(offset, out) {
    const cap = this.capacity;
    const base = CONTROL_SIZE;
    let written = 0;
    let off = offset;
    while (written < out.length) {
      const o = off % cap;
      const space = cap - o;
      const n = Math.min(out.length - written, space);
      out.set(this.bytes.subarray(base + o, base + o + n), written);
      written += n;
      off = (off + n) >>> 0;
    }
  }

  /** @param {Uint8Array} payload */
  tryPush(payload) {
    const max = Math.min(MAX_FRAME_PAYLOAD, this.capacity - LEN_SIZE);
    if (payload.byteLength > max) {
      this.bumpDrops();
      return false;
    }
    const need = LEN_SIZE + payload.byteLength;
    if (this.availableWrite() < need) {
      this.bumpDrops();
      return false;
    }
    const head = this.loadHead();
    const lenBytes = new Uint8Array(4);
    new DataView(lenBytes.buffer).setUint32(0, payload.byteLength, true);
    this.#writeBytes(head, lenBytes);
    this.#writeBytes((head + LEN_SIZE) >>> 0, payload);
    const newHead = (head + need) & this.mask;
    Atomics.store(this.i32, this.#atomIndex(OFF_HEAD), newHead);
    Atomics.notify(this.i32, this.#atomIndex(OFF_HEAD));
    return true;
  }

  /** @param {Uint8Array} out */
  tryPop(out) {
    if (this.availableRead() < LEN_SIZE) return null;
    const tail = this.loadTail();
    const lenBytes = new Uint8Array(4);
    this.#readBytes(tail, lenBytes);
    const len = new DataView(lenBytes.buffer).getUint32(0, true);
    const max = Math.min(MAX_FRAME_PAYLOAD, this.capacity - LEN_SIZE);
    if (len > max) {
      Atomics.add(this.i32, this.#atomIndex(OFF_OVERRUNS), 1);
      return null;
    }
    const need = LEN_SIZE + len;
    if (this.availableRead() < need) return null;
    if (out.byteLength < len) return null;
    const slice = out.subarray(0, len);
    this.#readBytes((tail + LEN_SIZE) >>> 0, slice);
    const newTail = (tail + need) & this.mask;
    Atomics.store(this.i32, this.#atomIndex(OFF_TAIL), newTail);
    Atomics.notify(this.i32, this.#atomIndex(OFF_TAIL));
    return len;
  }
}

export function sabOk() {
  return (
    globalThis.crossOriginIsolated === true &&
    typeof SharedArrayBuffer === "function"
  );
}
