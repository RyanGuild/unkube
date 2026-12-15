# unkube

Browser Kubernetes: real kubelets inside [unkernel](https://unkernel.dev/) Dedicated Workers, plus a thin registry CORS proxy. UI is a single SolidJS SPA (`packages/unkube-app`).

## Packages

| Package | What |
| --- | --- |
| [`packages/unkube-app`](packages/unkube-app) | **SolidJS SPA** — ClusterSession, CP/node/preview panels, soft-nav |
| [`packages/unkernel-spike`](packages/unkernel-spike) | CP/node guest runtime (`createCpGuestWeb`, lifecycle, fabric attach) |
| [`packages/registry-proxy`](packages/registry-proxy) | Cloudflare Worker registry CORS + digest proxy |
| [`packages/fabric-rings`](packages/fabric-rings) | `#![no_std]` SPSC length-prefixed frame rings (wasm32) |
| [`packages/fabric-hub`](packages/fabric-hub) | SharedWorker JS demux + SAB/WS smoke (fabric-v0) |

```bash
cd packages/unkernel-spike && npm i && npm test && npm run artifacts:ensure
cd packages/unkube-app && npm i && npm run dev
# → http://127.0.0.1:5177/   (#/cp, #/nodes/worker-1, #/preview)
```

Needs Node ≥ 24.20 (JSPI) on arm64 for the unkernel spikes. Guest is aarch64 Wasm. Chrome/Edge 137+ with COOP/COEP (Vite headers).

## Docs & spec

| Path | What |
| --- | --- |
| [`docs/`](docs/) | UI mockups, HTML element notes, registry-proxy + apiserver + [fabric-v0 spike](docs/fabric-v0-spike.md) |
| [`docs/unkernel-apiserver.md`](docs/unkernel-apiserver.md) | CP guest status, pins, M4 k3s gate |
| [`spec/`](spec/) | Typed HTML DSL experiment (`elements.ts` / nesting) |
| [`plans/`](plans/) | Sequencing + fabric architecture / Shape B + apiserver BUILD plans |
| [`plans/apiserver-build.plan.md`](plans/apiserver-build.plan.md) | CP BUILD plan (M0–M5) |
