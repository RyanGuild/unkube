# fabric-rings

Owned `#![no_std]` SPSC ring crate for the unkube Shape B inter-tab fabric.

- **ABI:** [`LAYOUT.md`](./LAYOUT.md) — control block + u32-LE length-prefixed IPv4 frames
- **API:** `RingMut::try_push` / `try_pop`, `RingWriter` / `RingReader`
- **Wasm:** raw C ABI exports (`ring_init`, `ring_try_push`, `ring_try_pop`, …) — no wasm-bindgen
- **Tests:** host `cargo test` on a `Vec<u8>` backend (no browser)

## Build

```bash
# Host unit tests
cargo test

# wasm32 module (written to pkg/fabric_rings.wasm)
npm run build:wasm
# or:
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/fabric_rings.wasm pkg/
```

## Decisions (M0)

| Item | Choice |
| --- | --- |
| Crate path / name | `packages/fabric-rings` / `fabric-rings` |
| Wasm glue | Raw `extern "C"` exports (not wasm-bindgen) |
| Length field | u32 little-endian |
| Payload | Opaque bytes; fabric treats as raw IPv4 |
| Notify | Left to hub (Atomics.wait/notify or MessagePort kick) |
