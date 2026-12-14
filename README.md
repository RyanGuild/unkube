# unkube

Browser Kubernetes: real kubelets inside [unkernel](https://unkernel.dev/) tabs, plus a thin registry CORS proxy.

## Packages

| Package | What |
| --- | --- |
| [`packages/unkernel-spike`](packages/unkernel-spike) | Boot Alpine (and a KubeSolo API server) under unkernel |
| [`packages/registry-proxy`](packages/registry-proxy) | Cloudflare Worker registry CORS + digest proxy |
| [`packages/fabric-rings`](packages/fabric-rings) | `#![no_std]` SPSC length-prefixed frame rings (wasm32) |
| [`packages/fabric-hub`](packages/fabric-hub) | SharedWorker JS demux + SAB/WS smoke (fabric-v0) |

```bash
cd packages/unkernel-spike && npm i && npm run boot:apiserver
cd packages/fabric-hub && npm i && npm test && npm run dev
```

Needs Node ≥ 24.20 (JSPI) on arm64 for the unkernel spikes. Fabric hub smoke runs on ordinary Node 22+ / Chromium with COOP/COEP.

## Docs & spec

| Path | What |
| --- | --- |
| [`docs/`](docs/) | UI mockups, HTML element notes, registry-proxy + apiserver + [fabric-v0 spike](docs/fabric-v0-spike.md) |
| [`spec/`](spec/) | Typed HTML DSL experiment (`elements.ts` / nesting) |
| [`plans/`](plans/) | Sequencing + fabric architecture / Shape B BUILD plans |
