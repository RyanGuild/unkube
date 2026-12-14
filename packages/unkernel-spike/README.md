# unkernel spike

Boot real Linux (unkernel) for unkube node tabs — and an **initial API server** kubelets can talk to.

## Proven (Node)

```bash
cd ~/unkube/packages/unkernel-spike
npm run boot            # base shell → uname → BOOT_OK (~2s)
npm run boot:alpine     # Alpine 3.24 → ALPINE_BOOT_OK (~3s after distro cache)
npm run boot:apiserver  # Alpine + KubeSolo → APISERVER_VERSION_OK (~30s after binary cache)
```

### API server spike

`boot-apiserver.mjs` boots Alpine under unkernel (`cpus: 2`, direct host net) and runs **Portainer KubeSolo** (musl arm64, pinned `v1.3.2`). Guest proof:

- listens on `0.0.0.0:6443`
- `GET https://127.0.0.1:6443/version` → Kubernetes `v1.36.6+kubesolo-v1.3.2`
- admin kubeconfig at `/var/lib/kubesolo/pki/admin/admin.kubeconfig`

First run downloads ~74 MiB into `artifacts/` (gitignored). Fake-TCP / LAN fabric is **not** required for this spike.

**Why not Talos / linuxkit / Flatcar as the guest OS?** Those are full immutable K8s OSes with their *own* kernel + init. unkernel *is* the WASM kernel; we only swap userspace. KubeSolo is a tiny single-binary embedded control plane that fits that model (Alpine userspace + static binary). See Library `docs/unkernel-apiserver.md`.

## Browser (localhost)

```bash
npm run dev           # http://127.0.0.1:5177/
```

- Interactive: http://127.0.0.1:5177/ → **Boot base shell**
- Auto-boot: http://127.0.0.1:5177/auto.html

Needs Chrome/Edge 137+ (JSPI). Vite sends COOP/COEP for later SAB work.

## Notes

- `optimizeDeps.exclude: ["unkernel"]` so `unkernel.wasm` loads correctly
- Guest log showed `kwnet: no host network` on earlier boots without `net` — apiserver spike uses `directBackend()`
- `cpus: 2` + SMP gives `cpuset cpu memory pids` (required for k8s)
