# fabric-hub

Shape B fabric-v0 hub: SharedWorker JS demux (MessagePort frames), SAB rings
(JS Atomics matching `fabric-rings` LAYOUT — echoed via Dedicated Worker;
Chromium SharedWorker rejects SAB), WS fallback, and a host-side unkernel
`NetTunnel` adapter.

## Run

```bash
cd packages/fabric-hub
npm i
npm run build:rings   # builds ../fabric-rings wasm into public/wasm/
npm test              # Node unit tests (ring / demux / frame / tunnel)
npm run dev           # http://127.0.0.1:5178/  (COOP/COEP + /fabric-ws)
```

Open Chrome/Edge:

| Page | Marker |
| --- | --- |
| `/sab-smoke.html` | `FABRIC_RING_SAB_OK` |
| `/demux.html` (two tabs) | `FABRIC_DEMUX_OK` |
| `/ws-smoke.html` (two tabs, preferSab=false) | `FABRIC_WS_OK` |
| `/guest-tunnel.html` | `FABRIC_TUNNEL_ADAPTER_OK` (host API) |

## Layout

| Path | Role |
| --- | --- |
| `fabric-worker.js` | SharedWorker registry + demux |
| `src/ring.js` | SAB Atomics port of `fabric-rings` ABI |
| `src/demux.js` | Dest-IP router |
| `src/frame.js` | Length-prefixed codec (SAB + WS) |
| `src/tunnel-adapter.js` | `NetTunnel` for `createKernel({ netTunnel })` |
| `server.mjs` | Static + COOP/COEP + WS relay |

## Decisions

- Crate: `packages/fabric-rings` (raw wasm exports, not wasm-bindgen)
- Cross-context rings: JS Atomics on SAB (wasm linear memory is not shared across contexts); same wasm still loaded for magic/version + same-context smoke
- Notify: MessagePort `kick` + short poll in the worker
- IP policy: `10.250.<n>.1` under `10.250.0.0/16`
