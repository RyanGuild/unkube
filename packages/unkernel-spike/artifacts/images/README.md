# Preloaded OCI/docker image tars (gitignored)

Used by browser CP to `ctr -n k8s.io images import` into guest containerd
(IfNotPresent) while Wisp egress is stubbed.

| File | Refs |
| --- | --- |
| `pause-3.10.tar` | `registry.k8s.io/pause:3.10` |
| `coredns-1.14.4.tar` | `docker.io/coredns/coredns:1.14.4` |

Regenerate: `npm run images:ensure` (needs `wrangler` on :8787 or Docker).
Isomorphic registry API: same-origin `/v2` (Vite → wrangler locally; CF Worker in prod).
