/** Mirror of packages/fabric-rings/LAYOUT.md — keep in sync. */

export const MAGIC = 0x554b5247; // UKRG
export const VERSION = 1;
export const CONTROL_SIZE = 64;
export const FLAG_INITIALIZED = 1;
export const LEN_SIZE = 4;
export const MAX_FRAME_PAYLOAD = 65535;

export const OFF_MAGIC = 0;
export const OFF_VERSION = 4;
export const OFF_FLAGS = 6;
export const OFF_CAPACITY = 8;
export const OFF_HEAD = 16;
export const OFF_TAIL = 20;
export const OFF_DROPS = 24;
export const OFF_OVERRUNS = 28;
export const OFF_GENERATION = 32;

export function isPowerOfTwo(n) {
  return n > 0 && (n & (n - 1)) === 0;
}

export function totalSize(capacity) {
  return CONTROL_SIZE + capacity;
}
