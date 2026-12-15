# unkernel spike

Runtime for unkube guests: Alpine + KubeSolo CP, node Dedicated Workers, Shape B
fabric attach. **UI lives in [`packages/unkube-app`](../unkube-app)** (SolidJS SPA).

## Proven (Node)

```bash
cd packages/unkernel-spike
npm install          # Node ≥24.20
npm test             # lifecycle state machine
npm run boot         # base shell → BOOT_OK
npm run boot:alpine  # Alpine → ALPINE_BOOT_OK
npm run boot:apiserver          # one-shot → APISERVER_VERSION_OK / APISERVER_SPIKE_OK
npm run boot:apiserver:stay     # stay-up → CP_STAY_UP_OK (SIGINT to stop)
```

Pins live in [`cp/manifest.json`](./cp/manifest.json). Library API: [`cp/create-cp-guest.mjs`](./cp/create-cp-guest.mjs).

### API server / CP guest

`createCpGuest()` boots Alpine under unkernel (`cpus: 2`, `memoryMiB: 1536`, direct host net) and runs **Portainer KubeSolo** (musl arm64, pinned `v1.3.2`). Guest proof:

- listens on `0.0.0.0:6443`
- `GET https://127.0.0.1:6443/version` → Kubernetes `v1.36.6+kubesolo-v1.3.2`
- admin kubeconfig at `/var/lib/kubesolo/pki/admin/admin.kubeconfig`

**Scheduler / multi-worker:** KubeSolo is single-node. CP-v0 stays on KubeSolo; **k3s before multi-worker Ready**.

## Browser (SPA)

```bash
npm run artifacts:ensure   # alpine.erofs + KubeSolo → /artifacts/
npm run dev                # delegates to packages/unkube-app → http://127.0.0.1:5177/
```

| URL | Role |
| --- | --- |
| http://127.0.0.1:5177/ | Cluster overview |
| http://127.0.0.1:5177/#/cp | CP Boot/Stop + console |
| http://127.0.0.1:5177/#/nodes/worker-1 | Node Play/Stop (Dedicated Worker) |
| http://127.0.0.1:5177/#/preview | In-process preview gateway |

Legacy `/cp.html`, `/preview.html`, `/worker-stub.html` redirect into hash routes.
Node compute is `createKernel({ worker: true })` via `create-node-guest-web.js` —
**not** a browser tab. Interim Ready = fabric proof (not kubelet join).

Optional shell-only Vite: `npm run dev:shell` on port **5178** (`/shell.html`, `/auto.html`). Port 5177 is reserved for the SPA.

## Layout

| Path | Role |
| --- | --- |
| `cp/manifest.json` | Artifact pins + memory floor + scheduler note |
| `cp/guest-scripts.mjs` | Guest install/start/probe scripts |
| `cp/lifecycle.mjs` | Play/Stop state machine (no TabOpen) |
| `cp/create-cp-guest.mjs` | Node `createCpGuest()` |
| `cp/create-cp-guest-web.js` | Browser CP boot |
| `cp/create-node-guest-web.js` | Browser node Dedicated Worker boot |
| `boot-apiserver.mjs` | CLI wrapper (one-shot or stay-up) |

## Notes

- `optimizeDeps.exclude: ["unkernel"]` so `unkernel.wasm` loads correctly
- Use `memoryMiB` for guest RAM; `cpus: 2` needs worker mode in the browser
