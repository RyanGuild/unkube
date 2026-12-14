# Initial API server from unkernel

**Status:** working spike on Node (2026-12-14, America/New_York)

**Public repo:** [github.com/RyanGuild/unkube](https://github.com/RyanGuild/unkube) (`main` + branch `cursor/unkernel-apiserver-88fa`)

## What runs

| Piece | Choice |
| --- | --- |
| Host | Ryan’s Mac, `packages/unkernel-spike` |
| Guest kernel | unkernel `0.3.0-261211-8c60aa6` (SMP, `cpus: 2`) |
| Userspace | Alpine 3.24 (cached erofs) |
| Control plane | [Portainer KubeSolo](https://github.com/portainer/kubesolo) `v1.3.2` musl arm64 |
| Proof | Guest `curl -k https://127.0.0.1:6443/version` → `v1.36.6+kubesolo-v1.3.2` |
| Wall time | ~31 s after binary cache (first download ~74 MiB) |

```bash
cd ~/unkube/packages/unkernel-spike
npm run boot:apiserver
```

Markers: `PREFLIGHT_OK` → `INSTALL_OK` → `START_ISSUED` → `APISERVER_VERSION_OK` → `APISERVER_SPIKE_OK`.

Kubeconfig (inside guest): `/var/lib/kubesolo/pki/admin/admin.kubeconfig`.

## Why KubeSolo (not a full immutable K8s OS image)

“Tiny immutable K8s OS” usually means **Talos**, **linuxkit/kubernetes**, **Flatcar**, **Bottlerocket**, or **Kairos**. Those ship **their own kernel + init**. unkernel **is** the kernel (Linux → Wasm); the spike only attaches a distro image as userspace. Booting a Talos/linuxkit disk as root under unkernel’s kernel is not a small path.

Closest fit under that constraint:

- **Alpine userspace** (already proven in the boot spike) + **KubeSolo** single static binary (embedded apiserver + kine + controllers; designed for embedded / read-only root).
- Alternative later: Debian + k3s (unkernel’s own Kubernetes app path) if we need a full scheduler / multi-node join semantics KubeSolo skips.

## Out of scope (intentionally)

- Fake-TCP / SAB / WS fabric between tabs
- Exposing `:6443` to the host LAN or another browser tab
- Real kubelet registration (next sequencing step after fabric or vsock bridge)
- Persistent data disk (spike uses tmpfs under `/var/lib/kubesolo`)

## Next

1. Keep CP as an **unkernel guest on Infra** (answers sequencing open Q1/Q2 for now).
2. Bridge guest `:6443` to host/other tabs via vsock/`vm.connect` or the future fake-TCP fabric.
3. Point a worker-tab kubelet at that URL once fabric exists.
