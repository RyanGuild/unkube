# unkube

Browser Kubernetes: real kubelets inside [unkernel](https://unkernel.dev/) tabs, plus a thin registry CORS proxy.

## Packages

| Package | What |
| --- | --- |
| [`packages/unkernel-spike`](packages/unkernel-spike) | Boot Alpine (and a KubeSolo API server) under unkernel |
| [`packages/registry-proxy`](packages/registry-proxy) | Cloudflare Worker registry CORS + digest proxy |

```bash
cd packages/unkernel-spike && npm i && npm run boot:apiserver
```

Needs Node ≥ 24.20 (JSPI) on arm64 for the unkernel spikes.

## Docs & spec

| Path | What |
| --- | --- |
| [`docs/`](docs/) | UI mockups, HTML element notes, registry-proxy + apiserver spike writeups |
| [`spec/`](spec/) | Typed HTML DSL experiment (`elements.ts` / nesting) |
| [`plans/`](plans/) | Sequencing + fabric architecture / Shape B BUILD plans (plan-only; not implemented yet) |
