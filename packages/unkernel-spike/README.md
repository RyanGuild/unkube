# unkernel spike

Boot real Linux (unkernel) for unkube node tabs — and a **control-plane guest** kubelets can talk to (loopback today; fabric later).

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
- admin kubeconfig at `/var/lib/kubesolo/pki/admin/admin.kubeconfig` (optional host capture via `APISERVER_KUBECONFIG_OUT`)

First run downloads ~74 MiB into `artifacts/` (gitignored). Fake-TCP / LAN fabric is **not** required for loopback proof.

Optional disposable data disk plan: `APISERVER_DATA_DISK=./artifacts/cp-data.img` (still defaults to tmpfs `/var/lib/kubesolo` unless you mount the disk in-guest).

**Scheduler / multi-worker:** KubeSolo is single-node (`NodeSetter`, no clustering). CP-v0 stays on KubeSolo; **k3s before multi-worker Ready** (see `docs/unkernel-apiserver.md`).

## Browser (localhost)

```bash
npm run artifacts:ensure   # alpine.erofs + KubeSolo → /artifacts/ (same-origin)
npm run dev                # http://127.0.0.1:5177/
```

Browser CP must load Alpine from `/artifacts/alpine.erofs`, not the GitHub release URL:
Vite sends COEP `require-corp`, and release assets have no CORP/ACAO → `BootError: Failed to fetch`.
`artifacts:ensure` copies from `~/.cache/unkernel/<ver>/` when present, otherwise downloads once.

| URL | Role |
| --- | --- |
| http://127.0.0.1:5177/ | Interactive base shell |
| http://127.0.0.1:5177/auto.html | Auto-boot shell smoke |
| http://127.0.0.1:5177/cp.html | **Infra CP** Boot/Stop + Play/Stop worker stub |
| http://127.0.0.1:5177/cp.html?autostart=1 | Autostart CP |

Needs Chrome/Edge 137+ (JSPI). Vite sends COOP/COEP. Browser CP uses `createKernel({ worker: true })` so `cpus: 2` SMP can run off the main thread, and attaches Shape B fabric `netTunnel` (SharedWorker hub) so dmesg shows `eth0: kwnet host network` instead of `kwnet: no host network`. Markers: `FABRIC_CP_ATTACHED`, `HOST_NET_OK`, `CP_BROWSER_BOOT_OK`, `CP_PLAY_STOP_OK`.

Worker Play opens `worker-stub.html` (interim UX Ready — **not** kubelet join). Join waits on guest TCP over fabric + k3s gate.

## Layout

| Path | Role |
| --- | --- |
| `cp/manifest.json` | Artifact pins + memory floor + scheduler note |
| `cp/guest-scripts.mjs` | Guest install/start/probe scripts |
| `cp/lifecycle.mjs` | Play/Stop state machine |
| `cp/create-cp-guest.mjs` | Node `createCpGuest()` |
| `cp/create-cp-guest-web.js` | Browser CP boot |
| `boot-apiserver.mjs` | CLI wrapper (one-shot or stay-up) |

## Notes

- `optimizeDeps.exclude: ["unkernel"]` so `unkernel.wasm` loads correctly
- Use `memoryMiB` (not the legacy `memory` alias) for guest RAM
- `cpus: 2` + SMP gives `cpuset cpu memory pids` (required for k8s)
