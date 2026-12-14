# fabric-rings control-block + frame ABI

Frozen for fabric-v0. JS Atomics views and wasm exports must match this layout.

## Shared buffer overview

```
offset 0
┌─────────────────────────────────────────────┐
│ ControlBlock (64 bytes, fixed)              │
├─────────────────────────────────────────────┤
│ Payload region (capacity bytes, power of 2) │
└─────────────────────────────────────────────┘
total size = 64 + capacity
```

`capacity` is the size of the **payload region only** (not including the control block).
It **must** be a power of two and at least `8` (enough for one empty length header attempt).

## ControlBlock (64 bytes)

All multi-byte integers are **little-endian**.
Atomics for `head` / `tail` / counters use `SeqCst` in Rust; JS should use `Atomics.*` (seq-cst).

| Offset | Size | Type | Name | Notes |
| --- | --- | ---: | --- | --- |
| 0 | 4 | u32 | `magic` | `0x554B5247` (`UKRG`) |
| 4 | 2 | u16 | `version` | `1` |
| 6 | 2 | u16 | `flags` | bit0 = initialized |
| 8 | 4 | u32 | `capacity` | payload bytes; power of two |
| 12 | 4 | u32 | `_pad0` | reserved; write 0 |
| 16 | 4 | atomic u32 | `head` | write index into payload (mod capacity) |
| 20 | 4 | atomic u32 | `tail` | read index into payload (mod capacity) |
| 24 | 4 | atomic u32 | `drops` | failed `try_push` when full / rejected |
| 28 | 4 | atomic u32 | `overruns` | reserved (reader saw torn/corrupt); v0 unused |
| 32 | 4 | atomic u32 | `generation` | bump on re-init / reconnect |
| 36 | 28 | bytes | `_reserved` | zero |

`head` and `tail` are **byte offsets** into the payload region, always in `[0, capacity)`.
Available bytes to write: `(tail - head - 1) & (capacity - 1)` (one slot kept empty to distinguish full vs empty).
Available bytes to read: `(head - tail) & (capacity - 1)`.

**Producer** advances `head` after writing a frame.
**Consumer** advances `tail` after reading a frame.
SPSC only: one writer, one reader.

## Frame format (inside payload)

Length-prefixed blob, little-endian:

| Field | Size | Notes |
| --- | ---: | --- |
| `len` | 4 | u32 LE — payload byte count |
| `payload` | `len` | raw **IPv4** packet (default); opaque to the ring |

Max frame payload: `min(65535, capacity - 4)`. Oversize → reject, `drops++`, ring unchanged.

A frame occupies `4 + len` bytes contiguously in the ring, wrapping at `capacity` (byte-wise wrap).

## Magic / version attach rules

Refuse attach / `init` if:

- `magic != 0x554B5247`
- `version != 1`
- `capacity` is 0 or not a power of two
- buffer length `< 64 + capacity`

## JS ownership

1. Page or SharedWorker allocates `SharedArrayBuffer` of size `64 + capacity` (or a shared `WebAssembly.Memory`).
2. Call `ring_init` (wasm) or JS `Ring.init` once from the owner.
3. Share the SAB with the peer context via `postMessage`.
4. Both sides load the same `fabric-rings` wasm **or** use the JS Atomics port in `packages/fabric-hub` that mirrors this layout.
5. Writer uses uplink; reader uses the peer’s view of the same buffer.

## Memory order

- Load `head`/`tail` with acquire (JS: `Atomics.load`).
- Store new `head`/`tail` with release (JS: `Atomics.store`).
- Rust implementation uses `Ordering::SeqCst` for simplicity in v0 (stronger than needed).
