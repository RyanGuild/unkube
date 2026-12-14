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
Node: Absent → TabOpen → Booting → Joining → Ready → Stopping → Absent
```

Implemented in `packages/unkernel-spike/cp/lifecycle.mjs` and wired on `/cp.html`. Worker Play opens an interim stub tab (shell UX Ready) — **not** kubelet registration.

## Out of scope / deferred

| Item | Status |
| --- | --- |
| Fake-TCP / SAB / WS fabric between tabs | Fabric plan; blocked for cross-tab join |
| Exposing `:6443` to host LAN or another tab | Blocked on fabric / vsock bridge |
| Remote kubelet registration (`KUBELET_JOIN_OK`) | Deferred (M3) — needs k3s + fabric |
| registry-proxy pull (`REGISTRY_PULL_OK`) | Deferred (M5) — needs CRI runtime |
| Persistent CP disk across refresh | Plan noted; v0 still tmpfs under `/var/lib/kubesolo` (optional `APISERVER_DATA_DISK` file) |

## Library

- Node: `import { createCpGuest } from "./cp/create-cp-guest.mjs"`
- Browser: `import { createCpGuestWeb } from "./cp/create-cp-guest-web.js"`
- BUILD plan: [`plans/apiserver-build.plan.md`](../plans/apiserver-build.plan.md)
