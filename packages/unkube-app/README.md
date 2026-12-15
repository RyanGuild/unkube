# unkube-app

SolidJS SPA shell for unkube: one document, Dedicated Worker nodes, soft-nav
`ClusterSession` that outlives route panels.

## Run

```bash
# artifacts (Alpine erofs, KubeSolo, curl, ctr) — once
cd ../unkernel-spike && npm run artifacts:ensure

cd ../unkube-app
npm install
npm run dev
```

Open **http://127.0.0.1:5177/** (hard-refresh if you previously had the spike
Vite on this port). COOP/COEP. Routes are hash-based:

| Path | Panel |
| --- | --- |
| `/#/` | Cluster overview + Play/Stop |
| `/#/cp` | CP console |
| `/#/nodes/worker-1` | Node console |
| `/#/preview` | In-process preview gateway |

Legacy spike URLs (`/cp.html`, `/preview.html`, `/worker-stub.html`) 302 into
these hash routes.

Optional registry pulls: run `wrangler` for `/v2` on `:8787` (Vite proxies).

## Invariants

- Soft-nav never calls Stop / `poweroff` / worker terminate.
- Play node = `createKernel({ worker: true })` + Shape B fabric attach.
- Preview uses `session.previewFetch` (no BroadcastChannel for the SPA panel).
- KubeSolo stays single-node; extra workers are interim Ready until k3s.
