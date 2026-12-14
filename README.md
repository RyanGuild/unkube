# unkube

Browser Kubernetes: real kubelets inside [unkernel](https://unkernel.dev/) tabs, plus a thin registry CORS proxy.

## Packages

| Package | What |
| --- | --- |
| [`packages/unkernel-spike`](packages/unkernel-spike) | Boot Alpine + KubeSolo CP guest; browser Infra Play/Stop (`/cp.html`) |
| [`packages/registry-proxy`](packages/registry-proxy) | Cloudflare Worker registry CORS + digest proxy |

```bash
cd packages/unkernel-spike && npm i && npm test && npm run boot:apiserver
# stay-up: npm run boot:apiserver:stay
# browser: npm run artifacts:ensure && npm run dev  →  http://127.0.0.1:5177/cp.html
```

Needs Node ≥ 24.20 (JSPI). Guest is aarch64 Wasm (host may be x86_64 or arm64).

## Docs & spec

| Path | What |
| --- | --- |
| [`docs/`](docs/) | UI mockups, HTML element notes, registry-proxy + apiserver writeups |
| [`docs/unkernel-apiserver.md`](docs/unkernel-apiserver.md) | CP guest status, pins, M4 k3s gate |
| [`spec/`](spec/) | Typed HTML DSL experiment (`elements.ts` / nesting) |
| [`plans/apiserver-build.plan.md`](plans/apiserver-build.plan.md) | CP BUILD plan (M0–M5) |
