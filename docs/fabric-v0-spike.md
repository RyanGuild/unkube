# fabric-v0 spike notes

Shape B inter-tab fabric implementation against
[`plans/fabric-shape-b-build.plan.md`](../plans/fabric-shape-b-build.plan.md)
and [`plans/inter-tab-lan.plan.md`](../plans/inter-tab-lan.plan.md).

## Markers

| Marker | Status |
| --- | --- |
| Ring crate `cargo test` | **Done** — `packages/fabric-rings` |
| `FABRIC_RING_SAB_OK` | **Done** — `/sab-smoke.html` (wasm + Dedicated Worker SAB echo; SharedWorker cannot take SAB in Chromium) |
| `FABRIC_DEMUX_OK` | **Done** — `/demux.html` ×2 (JS dest-IP demux over MessagePort frames) |
| `FABRIC_WS_OK` | **Done** — `/ws-smoke.html` + `/fabric-ws` relay (same length-prefixed codec) |
| `FABRIC_TUNNEL_ADAPTER_OK` | **Done** — host `NetTunnel` shape (`src/tunnel-adapter.js`) |
| `FABRIC_CP_ATTACHED` / `HOST_NET_OK` | **Done** — CP `/cp.html` Boot wires fabric tunnel; dmesg `eth0: kwnet host network` |
| `FABRIC_GUEST_TCP_OK` | **Deferred** — CP host tunnel attached; two-guest TCP by LAN IP not proven yet |
| `FABRIC_COREDNS_OK` | **Deferred** (M5 stretch) |

## Commands

```bash
cd packages/fabric-rings && cargo test && npm run build:wasm
cd packages/fabric-hub && npm i && npm test && npm run dev
# → http://127.0.0.1:5178/
```

## Decisions locked in this spike

| Item | Choice |
| --- | --- |
| Crate path / name | `packages/fabric-rings` / `fabric-rings` |
| Wasm glue | Raw `extern "C"` (not wasm-bindgen) |
| Length prefix | u32 little-endian |
| Cross-context SAB | JS Atomics port of LAYOUT.md; **Dedicated Worker** for SAB echo (SharedWorker in Chromium is not crossOriginIsolated and rejects SAB — hub demux uses MessagePort frames instead) |
| Notify | MessagePort `kick` + 2ms demux poll |
| LAN IPs | `10.250.<n>.1` under `10.250.0.0/16` |
| unkernel hook | `NetTunnel` / optional `createKernel({ netTunnel })` (`@internal` but exported); `RemoteTunnel` is the worker-side reference |

## unkernel API (M4)

Pinned package: `unkernel@0.3.0-261211-8c60aa6` (from `packages/unkernel-spike`).

Confirmed types in `dist/_chunks/index.d.mts`:

- `NetTunnel`: `ipv4`, `routesIPv4`, `sendPacket`, `onPacket`, optional `guestAddress` / `mtu` / `resolve` / `guestReset`
- `RemoteTunnel`: posts packets to the owner thread — pattern for our fabric adapter
- `CreateKernelOptions.netTunnel?: NetTunnel` (marked `@internal`, usable)

Host wiring sketch:

```js
import { createKernel, /* directBackend or wispBackend */ } from "unkernel/web";
import { FabricClient } from "fabric-hub/src/client.js";
import { tunnelForClient } from "fabric-hub/src/tunnel-adapter.js";

const client = new FabricClient();
await client.connect();
const netTunnel = tunnelForClient(client);
const vm = await createKernel({
  net: { kind: "net", backend: { kind: "wisp", servers: "wss://…" } }, // or stub
  netTunnel,
  // … distro / cpus …
});
```

Guest bring-up still needs: assign `client.lanIp` on the tunnel iface, route
`10.250.0.0/16` via it, then `nc`/`curl` by LAN IP.

### CP browser attach (2026-12-14)

`packages/unkernel-spike/cp/attach-fabric-net.js` + `create-cp-guest-web.js` connect
`FabricClient`, build `tunnelForClient`, and pass `{ net: wisp-stub, netTunnel }` into
`createKernel({ worker: true })`. Vite transforms unkernel `core.mjs` so worker mode
seeds `RemoteTunnel` from `opts.netTunnel.tunnelConfig()` and calls
`attachTailscale(opts.netTunnel)` (unkernel only auto-wired Tailscale before).

Observed: `FABRIC_CP_ATTACHED lanIp=10.250.0.1`, dmesg
`eth0: kwnet host network, MAC 52:54:00:12:34:56, MTU 1500` (no `kwnet: no host network`).

### Why guest TCP is still deferred

- Two unkernel tabs exchanging TCP by `10.250.x.y` not run yet.
- Wisp stub egress is intentionally offline (LAN-only); non-LAN connects log noise.

## COOP / COEP

`packages/fabric-hub/server.mjs` sets:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

Runtime gate: `crossOriginIsolated && typeof SharedArrayBuffer === "function"` → SAB; else WS.

## Failure modes observed / expected

- Missing COEP → no SAB → WS path (`preferSab: false` or auto)
- Multiple SharedWorker script URLs → split fabrics (keep one `/fabric-worker.js`)
- Transferring SAB in `postMessage` transfer list → avoid; share by clone
- **SharedWorker + SAB:** Chromium SharedWorkerGlobalScope reports `crossOriginIsolated=false`; posting SAB never delivers `ready` (messageerror / silent drop). Mitigation: MessagePort framed demux in the hub; SAB proven via Dedicated Worker.

## Out of scope (unchanged)

Shape A L4 LAN, soft-switch/tcpip.js, CoreDNS dig, kubelet, BroadcastChannel payloads, Rust demux.
