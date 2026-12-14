# unkube — before / around kubelets

## Locked decisions (Ryan, 2026-12-14)

### Runtime
**Containers run via real kubelets booted by unkernel inside each worker browser window/tab.**

- Infra page = control-plane / declaration (stays in this window)
- Worker Play → real browser tab (`node-tab` / node window)
- That window boots **unkernel** (Linux → Wasm) → **real kubelet** + containerd/runc-style stack inside the guest
- Not a fake browser kubelet / iframe-app / WebContainer as the primary path

### Networking
**Fake TCP on the host side (WebSockets and/or SharedArrayBuffer) so guests see a normal TCP stack — enough for a real CoreDNS (and kubelet↔apiserver, services) to run the cluster network.**

Implications:
- unkernel VMs keep talking “real” TCP/UDP inside the guest
- Between tabs / to CP, the host **emulates** the byte stream (WS for cross-context / remote-friendly; SAB for same-origin low-latency loops)
- DNS is not a special browser mock — **CoreDNS in the guest** answers `*.svc.cluster.local` etc. over that fabric
- ClusterIP / kube-proxy / CNI can stay closer to stock once L4 between nodes works

UI contract still holds: separate tabs = separate event loops for node/kubelet work.

### unkernel constraints to plan around

From unkernel’s k8s-oriented work (e.g. pithings/unkernel SMP / k3s path, and kin like tubernetes):

- **≥2 guest CPUs** for the SMP kernel (cgroup cpuset/cpu/memory that kubelet needs)
- Guest needs **cgroup v2**, kubelet-friendly networking (bridge/iptables/VXLAN as applicable)
- Persistent node state usually wants a **real disk** under `/var/lib/{kubelet,containerd,…}` (overlay-root quirks)
- Multi-tab clusters need that **fake-TCP fabric** (WS/SAB) between unkernel VMs so apiserver↔kubelet and CoreDNS/CNI can reach each other
- Image pulls still need a path out (Wisp / proxy); unkube’s **registry-proxy** should plug in here

## Already in place

| Piece | Status |
| --- | --- |
| Dream-cluster HTML DSL | done (`docs/dream-cluster.html`) |
| Typed element / nesting spec | done (`docs/html-elements-spec.md`, `spec/`) |
| Cluster UI mock (Infra + real worker tabs, Play/Stop) | mock (`docs/cluster-ui-mockup.html`, `node-tab.html`) |
| Registry proxy (CORS + digest) | local package (`packages/registry-proxy`) |
| Pulls via CF Worker / wrangler | preference recorded |
| **unkernel boot spike** | **done on Node** (base + Alpine); Vite at `http://127.0.0.1:5177/` — see `packages/unkernel-spike` |
| **Initial API server (CP)** | **spiked on Node** — Alpine + KubeSolo in unkernel; guest `:6443` `/version` OK (~31s). See `docs/unkernel-apiserver.md`, `npm run boot:apiserver` |

## What you’re still not done with

unkernel + fake TCP answer runtime + L4. Still needed:

### 1. Control-plane / API that kubelets talk to
**Spike done (2026-12-14); CP-v0 hardening in progress:** stay-up `createCpGuest()`, browser Infra boot/stop, Play/Stop contract. **Scheduler gate:** stay KubeSolo for single-node v0; **k3s before multi-worker**. Still needed: expose `:6443` to worker tabs (fabric), bootstrap creds, remote kubelet join.

### 2. Custom-element → cluster object model → CP apply
Parse `<unkube-*>` → API objects. Spec exists; runtime does not.

### 3. Node window lifecycle ↔ unkernel boot
Play/Stop → boot/teardown → Ready/NotReady; `autostart` resume. **CP-v0:** state machine + Infra `/cp.html` Boot/Stop + interim worker stub Play/Stop done; real worker unkernel+kubelet still open.

### 4. Fake-TCP fabric implementation
Choose/spike:
- **SharedArrayBuffer** ring for same-origin tab↔tab / tab↔SharedWorker (needs COOP/COEP)
- **WebSocket** (or WS to a local relay) when SAB isn’t available or for tooling
Plumb into unkernel’s host network hook so guest `connect()`/`accept()` map onto the fabric. Then run **real CoreDNS** on CP (or as a Deployment) and prove `api.checkout.svc` resolves + connects.

### 5. Scheduler
Place pods onto Ready kubelets.

### 6. Image pull path into the node
registry-proxy ↔ guest pull (via Wisp or TCP-fabric egress).

### 7. Volumes / ingress HTTP bridge
Can follow first Running pods + working DNS/TCP.

### 8. unkernel packaging
Artifact URL/pin, CPU/memory from `<unkube-cluster>`, multi-worker isolation.

## Suggested build order (revised)

1. **Spike: unkernel in one node tab** — boot → kubelet visible — **done (boot)**
2. **Minimal apiserver / CP** kubelet can register with — **spiked (KubeSolo :6443 in-guest)**; registration + cross-tab reachability still open
3. **Fake-TCP fabric v0** (SAB and/or WS) between Infra/CP and one worker — prove guest TCP
4. **Real CoreDNS** over that fabric — resolve a Service name from a worker
5. **CE runtime + apply** dream-cluster → API objects
6. **Wire Play/Stop** to unkernel lifecycle + Ready/NotReady
7. **Scheduler stub** + first Deployment pods (KubeSolo has no upstream scheduler — may need k3s or a host stub)
8. **Registry-proxy → node pull** with one dream-cluster image
9. Ingress / HTTP bridge / volumes for checkout-domain demo

## Open questions (narrower)

1. Where does the **apiserver** live (Infra, SharedWorker, or unkernel CP on Infra)? → **working assumption: unkernel CP guest on Infra** (KubeSolo spike).
2. Is **control-plane** also an unkernel guest (so CoreDNS/etcd/apiserver are in-guest), or host-side Wasm CP + unkernel only for workers? → **in-guest for now** (kine + apiserver inside KubeSolo).
3. Default fabric: **SAB-first** (perf) with **WS fallback**, or WS-only for simpler headers?
4. Exact **unkernel** artifact / host net hook to target.
5. Stay on **KubeSolo** vs switch to **k3s** (unkernel’s Debian Kubernetes app) once workers need a real scheduler / multi-node join?
