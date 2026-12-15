# unkube-app

SolidJS SPA shell for unkube: one document, Dedicated Worker nodes, soft-nav
`ClusterSession` that outlives route panels. Layout follows a Kindstep-style
side menu + bottom logs tray — unkube branding (graphite / teal), not a clone.

## Run

```bash
# artifacts (Alpine erofs, KubeSolo, curl, ctr) — once
cd ../unkernel-spike && npm run artifacts:ensure

cd ../unkube-app
npm install
npm run dev
```

Open **http://127.0.0.1:5177/** (hard-refresh if you previously had the spike
Vite on this port). COOP/COEP. Flow: **New cluster** (KubeSolo / k3s) from the
top bar → left menu lists that cluster’s resources. Logs live in the bottom
drawer only — use **Open logs** on a node (no above-the-fold console duplicate).

| Path | Panel |
| --- | --- |
| `/#/clusters/new` | Create cluster (KubeSolo or k3s) |
| `/#/` | Active cluster overview + Play/Stop |
| `/#/nodes` | Nodes listing (CP + workers) |
| `/#/nodes/worker-1` | Node controls (logs via drawer) |
| `/#/pods` | Pods (hello) |
| `/#/services` | Services / NodePorts + preview links |
| `/#/ingresses` | Ingresses + preview links |
| `/#/cp` | CP controls |
| `/#/preview` | In-process preview gateway |

Legacy spike URLs (`/cp.html`, `/preview.html`, `/worker-stub.html`) 302 into
these hash routes.

Optional registry pulls: run `wrangler` for `/v2` on `:8787` (Vite proxies).

## Preview iframe

Dark SPA `color-scheme` used to make nginx's default page nearly invisible
(white-on-white body; only links showed). Preview HTML is rewritten with
`color-scheme: only light` and explicit ink/paper colors before the blob URL
loads.

```bash
node scripts/preview-color-scheme-check.mjs
```

## Invariants

- Soft-nav never calls Stop / `poweroff` / worker terminate.
- Play node = `createKernel({ worker: true })` + Shape B fabric attach.
- Preview uses `session.previewFetch` (no BroadcastChannel for the SPA panel).
- KubeSolo stays single-node; extra workers are interim Ready until k3s.
