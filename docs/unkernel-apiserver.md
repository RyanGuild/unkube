# Initial API server from unkernel

**Status:** CP-v0 productionizing in progress (2026-12-14, America/New_York) — stay-up library + browser Boot/Stop + Play/Stop contract on KubeSolo; multi-worker/k3s deferred.

**Public repo:** [github.com/RyanGuild/unkube](https://github.com/RyanGuild/unkube)

## What runs

| Piece | Choice |
| --- | --- |
| Host | Node ≥24.20 (`packages/unkernel-spike`) or Chrome/Edge JSPI (`/cp.html`) |
| Guest kernel | unkernel `0.3.0-261211-8c60aa6` (SMP, `cpus: 2`) |
| Userspace | Alpine 3.24 (cached erofs) |
| Control plane | [Portainer KubeSolo](https://github.com/portainer/kubesolo) `v1.3.2` musl arm64 |
| Pins | `packages/unkernel-spike/cp/manifest.json` |
| Proof | Guest `curl -k https://127.0.0.1:6443/version` → `v1.36.6+kubesolo-v1.3.2` |
| Memory floor | **1536 MiB** (`memoryMiB`; surface later as `<unkube-cluster memory>`) |

```bash
cd packages/unkernel-spike
npm run boot:apiserver          # one-shot spike
npm run boot:apiserver:stay     # long-lived CP (CP_STAY_UP_OK)
npm run artifacts:ensure && npm run dev
# browser: http://127.0.0.1:5177/cp.html
# artifacts:ensure places alpine.erofs + kubesolo under /artifacts/ (same-origin;
# GitHub release distro URLs fail under Vite COEP require-corp)
```

### Markers

| Marker | Meaning |
| --- | --- |
| `PREFLIGHT_OK` → `INSTALL_OK` → `START_ISSUED` → `APISERVER_VERSION_OK` | Guest bring-up |
| `APISERVER_SPIKE_OK` | Node one-shot success |
| `CP_STAY_UP_OK` | Long-lived Node CP without immediate poweroff |
| `CP_BROWSER_BOOT_OK` | Infra `/cp.html` boot |
| `CP_PLAY_STOP_OK` | Lifecycle Ready + Stop armed |
| `COREDNS_IN_GUEST_OK` | kube-dns Service + coredns Deployment on guest API (pods use same kwnet/fabric host net) |
| `COREDNS_DIG_OK` / `COREDNS_POD_RUNNING` | Stronger DNS signals when attainable |
| `OVERLAY_OK` / `OVERLAY_BLOCKED` | Guest overlay module for container snapshots |
| `CONTAINER_PROBE_OK` / `CONTAINER_PROBE_BLOCKED` | Pause-pod / Running container attempt |
| `SCHEDULER_PATH_CHOSEN` | **KubeSolo for CP-v0; k3s required before multi-worker** |

Kubeconfig (inside guest): `/var/lib/kubesolo/pki/admin/admin.kubeconfig`  
Optional host capture: `APISERVER_KUBECONFIG_OUT=./artifacts/admin.kubeconfig`.

## Why KubeSolo (not a full immutable K8s OS image)

“Tiny immutable K8s OS” usually means **Talos**, **linuxkit/kubernetes**, **Flatcar**, **Bottlerocket**, or **Kairos**. Those ship **their own kernel + init**. unkernel **is** the kernel (Linux → Wasm); the spike only attaches a distro image as userspace. Booting a Talos/linuxkit disk as root under unkernel’s kernel is not a small path.

Closest fit under that constraint:

- **Alpine userspace** (already proven) + **KubeSolo** single static binary (embedded apiserver + kine + controllers; designed for embedded / read-only root).
- **Multi-worker path:** migrate CP guest to **k3s** (unkernel’s own Kubernetes app path) — KubeSolo has **no** kube-scheduler (uses `NodeSetter`) and **no** clustering.

## Scheduler decision (M4) — recorded

| Choice | CP-v0 |
| --- | --- |
| Stay on KubeSolo | **Yes** — single-node Infra CP, loopback/same-tab lifecycle |
| Multi-worker Ready | **Deferred** — requires **k3s server** (+ agents) and Shape B `FABRIC_GUEST_TCP_OK` |
| Escape hatch (custom NodeSetter fork) | **Not taken** — prefer k3s over maintaining a fork |

Marker: `SCHEDULER_PATH_CHOSEN=kubesolo-v0; multi-worker→k3s`.

## Play / Stop contract (M2)

```
CP:  Absent → Booting → Ready → Stopping → Absent
Node: Absent → Booting → Joining → Ready → Stopping → Absent
(Dedicated Worker via createKernel({ worker: true }); TabOpen retired — see packages/unkube-app)
```

Implemented in `packages/unkernel-spike/cp/lifecycle.mjs` and wired in the SolidJS SPA (`packages/unkube-app` ClusterSession). Worker Play spawns a Dedicated Worker via `create-node-guest-web.js` (interim Ready / fabric proof) — **not** kubelet registration.

## Browser host network (Shape B)

SPA `/#/cp` Boot attaches a fabric `NetTunnel` before `createKernel`:

- SharedWorker hub (`packages/fabric-hub`) assigns `10.250.x.1`
- `createKernel({ net: wisp-stub, netTunnel, worker: true })` so kwnet gets eth0
- Vite patches unkernel worker boot to plumb non-Tailscale `netTunnel` (see `vite.config.js`)

Markers: `FABRIC_CP_ATTACHED`, `HOST_NET_OK` (dmesg shows `eth0: kwnet host network`, not `kwnet: no host network`).

**CoreDNS / containers (same host net):** After Ready, browser CP imports preloaded image tars (`npm run images:ensure` → `/artifacts/images/*.tar` → `ctr images import --local`) then polls for `kube-dns` / CoreDNS. Overlay module is present (`OVERLAY_OK`). Registry API is isomorphic same-origin `/v2` (Vite→wrangler locally; CF Pages+Worker in prod). Live guest pulls use fetchRoutes + `hosts.toml` → `unkube-registry` → `/v2` (marker `REGISTRY_PULL_OK`); preload remains the durable IfNotPresent path (`IMAGE_PRELOAD_OK` → `COREDNS_POD_RUNNING` / `CONTAINER_PROBE_OK`).

**Hello + preview (UNK-18):** After image preload, Boot applies `hello` Deployment (`nginx:1.27-alpine`) + NodePort Service `:30080` + stub Ingress (`unkube-stub`, no controller). SPA `/#/preview` loads via in-process `ClusterSession.previewFetch` (CP guest HTTP) until direct `lanIp:30080` works (`FABRIC_GUEST_TCP_OK`).

**Also remaining:** full guest↔guest TCP (`FABRIC_GUEST_TCP_OK`). Stub `nft` for masquerade (no real netfilter).

## Out of scope / deferred

| Item | Status |
| --- | --- |
| Guest↔guest TCP by LAN IP (`FABRIC_GUEST_TCP_OK`) | Host tunnel attached; two-guest proof still open |
| Exposing `:6443` to another tab by LAN IP | Needs `FABRIC_GUEST_TCP_OK` |
| Remote kubelet registration (`KUBELET_JOIN_OK`) | Deferred (M3) — needs k3s + fabric TCP |
| registry-proxy live guest pull (`REGISTRY_PULL_OK`) | fetchRoutes + hosts.toml → same-origin `/v2` (Wisp stub OK); auth registries / multi-arch gaps remain |
| Persistent CP disk across refresh | Plan noted; v0 still tmpfs under `/var/lib/kubesolo` (optional `APISERVER_DATA_DISK` file) |

## Library

- Node: `import { createCpGuest } from "./cp/create-cp-guest.mjs"`
- Browser: `import { createCpGuestWeb } from "./cp/create-cp-guest-web.js"`
- BUILD plan: [`plans/apiserver-build.plan.md`](../plans/apiserver-build.plan.md)
