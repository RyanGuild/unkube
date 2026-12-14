# unkube

Browser Kubernetes: real kubelets inside [unkernel](https://unkernel.dev/) tabs, plus a thin registry CORS proxy.

## Packages

| Package | What |
| --- | --- |
| [`packages/unkernel-spike`](packages/unkernel-spike) | Boot Alpine + KubeSolo CP guest; browser Infra Play/Stop (`/cp.html`) |
| [`packages/registry-proxy`](packages/registry-proxy) | Cloudflare Worker registry CORS + digest proxy |
| [`packages/fabric-rings`](packages/fabric-rings) | `#![no_std]` SPSC length-prefixed frame rings (wasm32) |
| [`packages/fabric-hub`](packages/fabric-hub) | SharedWorker JS demux + SAB/WS smoke (fabric-v0) |

```bash
cd packages/unkernel-spike && npm i && npm test && npm run boot:apiserver
# stay-up: npm run boot:apiserver:stay
# browser: npm run artifacts:ensure && npm run dev  →  http://127.0.0.1:5177/cp.html
cd packages/fabric-hub && npm i && npm test && npm run dev
```

Needs Node ≥ 24.20 (JSPI) on arm64 for the unkernel spikes. Guest is aarch64 Wasm (host may be x86_64 or arm64). Fabric hub smoke runs on ordinary Node 22+ / Chromium with COOP/COEP.

## Docs & spec

| Path | What |
| --- | --- |
| [`docs/`](docs/) | UI mockups, HTML element notes, registry-proxy + apiserver + [fabric-v0 spike](docs/fabric-v0-spike.md) |
| [`docs/unkernel-apiserver.md`](docs/unkernel-apiserver.md) | CP guest status, pins, M4 k3s gate |
| [`spec/`](spec/) | Typed HTML DSL experiment (`elements.ts` / nesting) |
| [`plans/`](plans/) | Sequencing + fabric architecture / Shape B + apiserver BUILD plans |
| [`plans/apiserver-build.plan.md`](plans/apiserver-build.plan.md) | CP BUILD plan (M0–M5) |
