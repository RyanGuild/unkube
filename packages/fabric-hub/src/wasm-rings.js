/**
 * Load fabric-rings wasm (raw C ABI) into this context's linear memory.
 * Used for same-context smoke and magic/version probes. Cross-context SAB
 * rings use the JS Atomics port in ring.js (see LAYOUT.md).
 */

let modulePromise = null;

export function loadRingsModule(url = "/wasm/fabric_rings.wasm") {
  if (!modulePromise) {
    modulePromise = WebAssembly.compileStreaming(fetch(url)).catch(async () => {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      return WebAssembly.compile(buf);
    });
  }
  return modulePromise;
}

export async function instantiateRings(memoryPages = 16) {
  const mod = await loadRingsModule();
  const memory = new WebAssembly.Memory({ initial: memoryPages, maximum: memoryPages });
  const instance = await WebAssembly.instantiate(mod, {
    // no imports — pure C ABI on default memory
  });
  // Our cdylib uses the module's own memory export if present.
  const mem = instance.exports.memory || memory;
  return { instance, memory: mem, exports: instance.exports };
}

/**
 * Run init/push/pop in wasm linear memory (same-context).
 * @param {WebAssembly.Instance} instance
 * @param {WebAssembly.Memory} memory
 */
export function wasmRingSession(instance, memory) {
  const {
    ring_init,
    ring_try_push,
    ring_try_pop,
    ring_drops,
    ring_magic,
    ring_version,
    ring_control_size,
  } = instance.exports;

  const CONTROL = Number(ring_control_size());
  const capacity = 4096;
  const bufPtr = 1024; // leave low memory alone
  const bufLen = CONTROL + capacity;
  const dataPtr = bufPtr + bufLen + 64;
  const outPtr = dataPtr + 65536;

  const u8 = () => new Uint8Array(memory.buffer);

  return {
    magic: () => Number(ring_magic()),
    version: () => Number(ring_version()),
    init() {
      return ring_init(bufPtr, bufLen, capacity);
    },
    tryPush(bytes) {
      u8().set(bytes, dataPtr);
      return ring_try_push(bufPtr, bufLen, dataPtr, bytes.length);
    },
    tryPop(max = 65535) {
      const n = ring_try_pop(bufPtr, bufLen, outPtr, max);
      if (n <= 0) return n;
      return { n, bytes: u8().slice(outPtr, outPtr + n) };
    },
    drops() {
      return ring_drops(bufPtr, bufLen);
    },
  };
}
