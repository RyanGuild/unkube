---
name: API server BUILD plan
overview: Executable build plan to productionize the Alpine + KubeSolo control-plane guest under unkernel, wire Play/Stop to boot lifecycle, join real worker kubelets over Shape B fabric, close the scheduler/join gap (KubeSolo vs k3s), and pull images via registry-proxy. CP-v0 implementation in progress on this branch (M0–M2 + M4 gate recorded; M3/M5 deferred).
status: cp-v0-implementing
depends_on:
  - docs/unkernel-apiserver.md
  - plans/kubelet-sequencing.md
  - plans/inter-tab-lan.plan.md
  # fabric-shape-b-build.plan.md — Project plans/ (and repo when landed)
locked:
  - CP lives as an unkernel guest on Infra (Alpine userspace + pinned control-plane binary)
  - Spike CP is Portainer KubeSolo v1.3.2 musl arm64; may move to k3s for multi-node scheduler/join
  - Shape B L3 fabric for kubelet↔apiserver; Shape A is a non-goal
  - Worker Play opens a real node tab that boots unkernel + real kubelet
  - Image pulls go through packages/registry-proxy (CF Worker / wrangler)
---

# API server / control plane — BUILD plan

Spike proof + CP-v0 code live in [`docs/unkernel-apiserver.md`](../docs/unkernel-apiserver.md) and `packages/unkernel-spike/` (`cp/create-cp-guest.mjs`, `/cp.html`). Sequencing and fabric architecture live in [`plans/kubelet-sequencing.md`](./kubelet-sequencing.md), [`plans/inter-tab-lan.plan.md`](./inter-tab-lan.plan.md), and the Shape B fabric BUILD plan (`plans/fabric-shape-b-build.plan.md` in the Project plans store; land in-repo when that PR merges).

**CP-v0 task is active:** implement M0–M2 + record M4; defer M3 join and M5 pulls until fabric/k3s.

## North star

Infra tab boots (and keeps alive) a **control-plane unkernel guest** whose apiserver is reachable by **worker-tab kubelets** over the Shape B LAN. Play/Stop on the cluster UI maps to node-tab boot/teardown and Node Ready/NotReady. One dream-cluster Deployment can schedule, pull via **registry-proxy**, and reach Running.

```
Infra tab
  └─ unkernel CP guest (Alpine + KubeSolo|k3s)
        apiserver :6443 ──► Shape B fabric (10.250.x.y)
                                    ▲
Worker tab(s)                       │
  └─ unkernel + kubelet + containerd ─┘
        image pull ──► Wisp/egress ──► registry-proxy (CF Worker)
```

**Acceptance for “CP productionized enough for kubelets” (post–CP-v0):**

1. Infra Play (or `autostart`) boots CP guest; Stop tears it down cleanly.
2. Worker Play boots a node guest whose kubelet registers as a Node (or a documented interim join path).
3. Apiserver is reachable by **LAN IP** over Shape B (not only guest-loopback curl).
4. Scheduler story is explicit: stay on KubeSolo `NodeSetter` (single-node only) **or** migrate CP to k3s for multi-worker placement.
5. At least one image pull path is documented: guest → egress → `packages/registry-proxy`.

## What the spike already proved (do not redo)

| Fact | Evidence |
| --- | --- |
| unkernel boots Alpine with `cpus: 2`, cgroup v2 `cpuset` | `PREFLIGHT_OK` in `boot-apiserver.mjs` |
| KubeSolo musl arm64 runs under that guest | `INSTALL_OK` / `START_ISSUED` |
| Embedded apiserver answers HTTPS `/version` on `:6443` | `APISERVER_VERSION_OK` → `v1.36.6+kubesolo-v1.3.2` |
| Admin kubeconfig path in-guest | `/var/lib/kubesolo/pki/admin/admin.kubeconfig` |
| Wall time ~31 s after binary cache | `docs/unkernel-apiserver.md` |
| Fake-TCP / Shape B **not** required for loopback proof | spike uses `directBackend()`, guest-local curl |

Pinned today: KubeSolo `v1.3.2`, asset SHA-256 in `boot-apiserver.mjs`, unkernel `0.3.0-261211-8c60aa6` (per spike doc).

## Locked constraints (do not reopen)

| Constraint | Build implication |
| --- | --- |
| CP = unkernel guest on Infra | Do not move apiserver to host-only Wasm / SharedWorker as the primary path |
| Alpine userspace + static CP binary | Do not chase Talos/linuxkit/Flatcar OS images (they bring their own kernel) |
| Real kubelets in worker tabs | CP must eventually accept **remote** kubelet registration, not only KubeSolo’s co-located kubelet |
| Shape B fabric for inter-tab L4 | kubelet↔apiserver and CoreDNS ride LAN IPs; no BroadcastChannel payloads |
| registry-proxy for pulls | Anonymous OCI via CF Worker; guest egress (Wisp / fabric) must reach it |
| Plan vs code | Plan + CP-v0 implementation on this branch |

## Package / layout sketch (proposed)

Concrete paths are proposals until implementation; adjust names in M0 if preferred.

| Path | Role |
| --- | --- |
| `packages/unkernel-spike/` | Keep Node boot scripts; evolve toward shared boot helpers used by browser Infra |
| `packages/cp-guest/` or spike submodule | CP config templates, pinned artifact manifests, guest bring-up scripts |
| Infra page / future CE runtime | Owns CP VM lifecycle (Play/Stop/`autostart`) |
| `docs/node-tab.html` → real node runtime | Worker unkernel + kubelet join |
| `packages/registry-proxy/` | Already exists — compose as pull egress target |
| `plans/fabric-shape-b-build.plan.md` | Fabric M0–M4 must land before cross-tab join proofs |
| This file | CP build order + decision gates |

## Relationship to Shape B fabric

Fabric and CP are **parallel tracks** until join time:

| Sequencing step | Owner plan | CP dependency |
| --- | --- | --- |
| 2. Minimal apiserver (loopback) | **Done** — this plan’s baseline | — |
| 3. Fabric-v0 (rings → demux → `netTunnel`) | `fabric-shape-b-build.plan.md` M0–M4 | CP guest needs a **fabric-routable LAN IP** when M4 lands |
| 4. Real CoreDNS over fabric | Fabric M5 + CP | Prefer CoreDNS in/beside CP guest |
| 5–6. CE apply + Play/Stop | This plan M2–M3 + CE work | UI drives CP + worker boots |
| 7. Scheduler | This plan M4 (KubeSolo vs k3s gate) | Blocks multi-worker Deployments |
| 8. registry-proxy pulls | This plan M5 | Needs worker runtime + egress |

**Hard rule:** do not block fabric-v0 on CP productionizing, and do not claim “kubelet join done” without fabric guest TCP (`FABRIC_GUEST_TCP_OK`) **or** an interim same-process/Node-only proof clearly labeled as non-final.

**CP fabric attachment (when fabric exists):**

1. Infra registers the CP tab/guest with the SharedWorker hub → LAN IP (e.g. `10.250.0.1`).
2. CP guest `netTunnel` claims that address; apiserver listens on `0.0.0.0:6443` (already true in spike).
3. Workers get `10.250.1.x`; kubelet `--server=https://10.250.0.1:6443` (or Service/DNS later).
4. TLS: distribute CA + bootstrap creds out-of-band via host channel (postMessage / SharedWorker control), not via plaintext BC payloads.

Until fabric M4: keep improving **in-guest** and **same-tab** CP lifecycle; mark cross-tab reachability as blocked on fabric.

---

## Milestones

### M0 — Harden the Node spike into a reusable CP guest recipe

**Goal:** Same proof as today, but packaged so browser Infra can call one API instead of a one-shot script.

1. Extract from `boot-apiserver.mjs`:
   - artifact pin table (KubeSolo URL, SHA-256, unkernel version, Alpine distro id)
   - guest config.yaml template
   - marker sequence: `PREFLIGHT_OK` → `INSTALL_OK` → `START_ISSUED` → `APISERVER_VERSION_OK`
2. Replace one-shot `poweroff` success path with a **long-lived** mode (`APISERVER_STAY_UP=1` or library `createCpGuest()` that returns `{ vm, kubeconfigPath, lanIp? }`).
3. Document memory floor (spike uses 1536 MiB); surface as `<unkube-cluster memory>` later.
4. Persistent data: replace pure tmpfs `/var/lib/kubesolo` with an unkernel disk mount plan (even if still disposable in v0) — call out overlay/root fights already noted in the spike.
5. Capture kubeconfig bytes to host (vsock/`vm.exec` cat) for later worker bootstrap — **do not** expose `:6443` on the real LAN yet.

**Exit:** `npm run boot:apiserver` still green; new stay-up smoke documented; pins live in one manifest file.

### M1 — Browser Infra boots CP (same-origin, no fabric required)

**Goal:** Infra page (or spike HTML) can boot the CP guest under Chrome/Edge JSPI the way `auto.html` boots a shell.

1. Reuse Vite COOP/COEP from `packages/unkernel-spike`.
2. Wire a **CP panel** action: Boot CP / Stop CP (can be behind a spike page before dream-cluster CE runtime).
3. Markers in page console / UI: same as Node spike plus `CP_BROWSER_BOOT_OK`.
4. Keep net as `directBackend()` or stub until fabric tunnel is ready; prove `/version` via `vm.exec` curl, not cross-tab.
5. Record wall-clock and memory on Mac/arm64 CI-ish notes (manual OK).

**Exit:** Documented browser path boots KubeSolo; Stop destroys the VM; refresh behavior specified (see M2).

### M2 — Play / Stop ↔ boot lifecycle (CP + worker contract)

**Goal:** UI semantics from `docs/cluster-ui-mockup.html` become real VM ops.

| UI signal | CP guest | Worker node tab |
| --- | --- | --- |
| Cluster / CP `autostart` | Boot CP on Infra connect | — |
| Worker **Play** | Require CP Ready (or queue) | `window.open(node-tab?…)` → boot unkernel |
| Worker **Stop** | — | teardown guest; Infra marks NotReady |
| Infra Stop cluster | poweroff CP; invalidate bootstrap | signal open workers to exit |

Implement as a **lifecycle state machine** (names illustrative):

```
CP:  Absent → Booting → Ready → Stopping → Absent
Node: Absent → TabOpen → Booting → Joining → Ready → Stopping → Absent
```

Requirements:

1. Map Ready/NotReady in Infra tree to real state (postMessage from node-tab → Infra, or SharedWorker registry later).
2. `autostart` on `<unkube-cluster>` / `<unkube-node>` resumes Booting without a second click.
3. Idempotent Stop (double-click safe); always free Wasm/SAB resources.
4. Failure surfaces: boot timeout, apiserver probe fail, tab closed by user → NotReady + toast/log.

**Exit:** Mock UI replaced or parallel spike UI shows live Ready driven by probes; checklist in spike notes.

**Depends on:** M1 for CP; worker boot can stay “shell only” until M3 if needed, but the **contract** must be written now.

### M3 — Kubelet join (credentials + registration path)

**Goal:** A worker guest kubelet appears as a Node in the CP apiserver — first same-host/interim, then over Shape B.

#### M3a — Join design against KubeSolo reality

KubeSolo is **intentionally single-node**: clustering removed; it embeds apiserver + controllers + **its own kubelet**; scheduling is **`NodeSetter`** (mutating webhook sets `spec.nodeName`), not upstream `kube-scheduler`. Multi-node kubelet join is **not** a supported KubeSolo product path.

Therefore M3 must pick an interim:

| Option | Meaning | Use when |
| --- | --- | --- |
| **A. CP-only KubeSolo** | Treat spike node as the only Node; worker tabs are **not** KubeSolo — they run stock kubelet+containerd joining a **different** CP | Only viable if CP is **k3s** (or equivalent) that accepts agents |
| **B. Stay KubeSolo, defer multi-node** | Productionize single-node CP+kubelet in Infra; worker Play is UX-only until CP migrates | Fastest CP polish; blocks dream-cluster multi-worker |
| **C. Dual-track** | Keep KubeSolo for apiserver API familiarity in spikes; stand up **k3s server** as the join target for workers | Extra work; clearest multi-worker path |

**Recommendation (build default):** **C with an explicit gate** — finish M0–M2 on KubeSolo (cheap, already spiked); before any “multi-worker Ready” claim, execute **M4 decision** and implement k3s (or documented host scheduler stub). Do not pretend KubeSolo NodeSetter is multi-tab scheduling.

#### M3b — Bootstrap mechanics (once CP accepts remote kubelets)

1. Extract cluster CA + bootstrap token / kubelet client cert from CP guest.
2. Deliver to node-tab via host control channel (never BC data path).
3. Worker guest: kubelet flags `--bootstrap-kubeconfig`, `--kubeconfig`, `--node-ip=<fabric LAN IP>`, cgroup driver aligned with unkernel cgroup v2.
4. Prove: `kubectl get nodes` in CP shows worker; Infra UI Ready mirrors that.

#### M3c — Fabric-backed join

Blocked on `FABRIC_GUEST_TCP_OK`. Until then, optional **same-VM** or **Node-only loopback** experiments are lab-only and must not be called join-complete.

**Exit:** Written join runbook + either (1) single-node KubeSolo Ready documented as interim, or (2) first remote kubelet Registered after M4/k3s.

### M4 — Scheduler gap: KubeSolo vs k3s (decision + implementation fork)

**Goal:** Resolve sequencing open Q5 with an executable choice.

#### Facts

| | **KubeSolo** (current spike) | **k3s** (unkernel Debian K8s app path) |
| --- | --- | --- |
| Apiserver | Yes (embedded) | Yes |
| Store | Kine/SQLite | etcd or kine (k3s default sqlite/embedded) |
| Scheduler | **No** — `NodeSetter` pins pods to the local node | **Yes** — standard scheduling to Ready nodes |
| Multi-node join | **Removed** by design | **First-class** (`k3s agent`) |
| Fit under unkernel | Alpine + static musl binary (proven) | Heavier; aligns with unkernel’s own k3s demos; likely Debian userspace |
| RAM / complexity | Smaller | Larger guest image + memory |

#### Decision gate (record in prefs / this plan’s Status when chosen)

1. **If dream-cluster needs ≥2 worker tabs with pod placement:** migrate CP guest to **k3s server**; workers run **k3s agent** or kubelet against that API. Retire KubeSolo for multi-node (may keep as ultra-light single-node demo).
2. **If v0 demo is single Infra node only:** stay on KubeSolo; use NodeSetter; skip remote join; still build fabric for CoreDNS/Service experiments on one node.
3. **Escape hatch:** host-side “scheduler stub” that PATCHes `spec.nodeName` like NodeSetter but targets worker node names — only if k3s migration is deferred **and** KubeSolo somehow exposes a multi-node apiserver (unlikely without forks). Prefer k3s over maintaining a fork.

#### Build steps once “migrate to k3s” is chosen

1. Spike Debian (or supported) userspace under unkernel with k3s server; prove `/version` + `kubectl get nodes`.
2. Pin k3s version + SHA; mirror artifact hygiene from KubeSolo spike.
3. Agent join from second guest over Shape B.
4. Update `docs/unkernel-apiserver.md` status; keep KubeSolo spike as historical path.
5. Revisit memory defaults in `<unkube-cluster>`.

**Exit:** ADR-style section in docs (or Status table below) + spike markers for the chosen path.

### M5 — Image pulls via registry-proxy

**Goal:** Worker (or single-node) runtime can pull one allowlisted OCI image used by dream-cluster.

Depends on: runnable containerd/CRI in guest; host egress (Wisp / `directBackend` / fabric egress); `packages/registry-proxy` (already on `main`).

1. Run `wrangler dev` locally (`http://127.0.0.1:8787`) per `docs/registry-proxy.md`.
2. Guest containerd registry mirror / hosts.toml pointing at a **host-reachable** proxy URL:
   - Node spike: proxy on host loopback via unkernel egress mapping
   - Browser: proxy origin allowed by CORS (`localhost` already allowlisted); guest must use an IP/name the fabric or Wisp can dial (not the browser’s `localhost` fantasy without a mapping)
3. Prove: `ctr images pull` or kubelet pod pull of e.g. `docker.io/library/nginx` through `/v2/docker.io/...`.
4. Digest path: prefer pull by digest so Worker’s SHA-256 verify runs.
5. Document failure modes: COEP/CORP on Pages vs Worker URL; anonymous-only (no private registries in v1); SSRF allowlist.

**Exit:** Marker `REGISTRY_PULL_OK` (guest) + notes linking registry-proxy smoke script.

### M6 — Production hardening (after first join + pull)

Not blocking CP-v0:

- Artifact caching / Service Worker or IndexedDB for KubeSolo|k3s binary (avoid 74 MiB every clean clone)
- Persistent CP disk across Infra refresh
- Rotate bootstrap tokens; avoid shipping admin.kubeconfig to every worker
- Metrics / readiness for Infra UI
- Align CP LAN IP + CoreDNS with fabric M5
- CI: Node `boot:apiserver` on arm64 where feasible; browser path remains manual checklist
- Pages COOP/COEP parity with fabric plan

---

## Spike / implementation ticket checklist (CP-v0)

Use as the implementation ticket body. Map to M0–M3 (+ M4 gate).

### Preconditions

- [ ] Read `docs/unkernel-apiserver.md`, this plan, `plans/kubelet-sequencing.md`
- [ ] Read fabric plans; know whether `FABRIC_GUEST_TCP_OK` exists yet
- [ ] Node ≥24 / arm64 for existing spikes; Chrome/Edge 137+ JSPI for browser
- [ ] Confirm KubeSolo pin still downloads; SHA matches

### Steps (order)

1. **M0** — stay-up library + pin manifest; keep loopback `/version` green  
2. **M1** — browser Infra CP boot/stop  
3. **M2** — Play/Stop state machine wired to VM lifecycle (CP first, workers second)  
4. **M4 gate** — record KubeSolo-vs-k3s choice before advertising multi-worker join  
5. **M3** — bootstrap + join path appropriate to that choice  
6. **M5** — registry-proxy pull once a runtime exists  
7. **Update** `docs/unkernel-apiserver.md` with production markers (not only spike)

### Explicitly out of scope for CP-v0

- Implementing Shape B rings / SharedWorker demux (fabric plan owns that)
- Full CE → API object apply pipeline (separate sequencing item)
- Ingress HTTP bridge / volumes
- Private registry auth
- Talos/linuxkit guest OS images

### Done when

- [ ] Stay-up CP guest + browser boot/stop documented  
- [ ] Play/Stop contract implemented or stubbed with real state transitions for CP  
- [ ] Scheduler/join decision recorded; remote kubelet either works or explicitly deferred  
- [ ] Shape B relationship documented in spike notes (blocked / partial / proven)  
- [ ] registry-proxy pull either proven or listed as next with exact blocker  

---

## Play / Stop sequence (normative sketch)

```
Infra loads (+ autostart?)
  → createKernel(CP) → install/start apiserver → probe /version → CP Ready
  → (optional) register CP on fabric hub → publish apiServerEndpoint

User Play on worker-2
  → window.open(node-tab?name=worker-2&api=…)
  → node-tab createKernel(worker) → attach fabric tunnel → start kubelet/agent
  → kubelet registers → Infra receives Ready (watch or event)

User Stop on worker-2
  → postMessage shutdown → kubelet drain/best-effort → vm poweroff → tab may close
  → Infra NotReady

User Stop cluster / leave Infra
  → signal workers → poweroff CP → drop fabric registration
```

---

## Tests & markers

| Marker | Meaning | Milestone |
| --- | --- | --- |
| `PREFLIGHT_OK` | SMP + cpuset | exists |
| `APISERVER_VERSION_OK` | Guest loopback `/version` | exists |
| `APISERVER_SPIKE_OK` | Full Node spike | exists |
| `CP_STAY_UP_OK` | Long-lived CP without immediate poweroff | M0 |
| `CP_BROWSER_BOOT_OK` | Infra/browser boot | M1 |
| `CP_PLAY_STOP_OK` | Lifecycle state machine | M2 |
| `KUBELET_JOIN_OK` | Remote or interim node Registered | M3 |
| `SCHEDULER_PATH_CHOSEN` | Docs record KubeSolo vs k3s | M4 |
| `K3S_APISERVER_OK` | If migrated | M4 |
| `REGISTRY_PULL_OK` | Pull via registry-proxy | M5 |

Automate Node markers in scripts; browser markers may be manual checklists until Playwright norms exist.

---

## Build order vs sequencing (revised pointer)

From `plans/kubelet-sequencing.md`, annotated:

1. unkernel node boot — **done**  
2. Minimal apiserver — **spiked**; **this plan M0–M1 productionizes**  
3. Fake-TCP / Shape B fabric-v0 — **fabric BUILD plan** (parallel; required before cross-tab join)  
4. Real CoreDNS — after fabric; CP guest is the natural home  
5. CE runtime + apply — parallel after API exists  
6. **Wire Play/Stop** — **this plan M2**  
7. **Scheduler** — **this plan M4** (KubeSolo NodeSetter ≠ multi-worker scheduler)  
8. **Registry-proxy → node pull** — **this plan M5**  

---

## Open questions

### Must resolve before multi-worker Ready

1. **KubeSolo vs k3s** (M4) — default recommendation above is migrate for ≥2 workers.  
2. **Bootstrap secret distribution** — postMessage vs SharedWorker control vs one-time kubeconfig inject.  
3. **Fabric readiness** — join over LAN blocked until tunnel API + `FABRIC_GUEST_TCP_OK`.

### Should resolve in M0–M2

4. **CP package layout** — keep everything in `unkernel-spike` vs `packages/cp-guest`.  
5. **Persistent disk** API for `/var/lib/{kubesolo,rancher}`.  
6. **Exact Ready probe** for Infra UI (exec curl vs kubectl from host-held kubeconfig vs watch over fabric).  
7. **Memory/CPU defaults** from `<unkube-cluster cpus memory>`.

### Can defer

8. HA control plane (non-goal for browser demo).  
9. Private registries.  
10. Replacing NodeSetter with a custom scheduler while staying on KubeSolo.  
11. Whether CoreDNS is static process vs Deployment after scheduler exists.

---

## Risks

| Risk | Mitigation |
| --- | --- |
| Assuming KubeSolo supports multi-node kubelet join | It does not; M4 gate before join claims |
| Fabric slip blocks all CP work | M0–M2 proceed on loopback/same-tab |
| 74–176 MiB binary in browser | Cache artifacts; stay-up; consider smaller online variant vs offline bundle |
| Overlay + containerd disk pressure | Dedicated disk mount; avoid copying huge binary into overlay (spike already runs from 9p) |
| registry-proxy reachable from guest but not from Wasm host mapping | Document address rewrite; test Node path first |
| Scope creep into fabric implementation | Point to fabric plan; CP only consumes LAN IP + tunnel |

---

## References

- [`docs/unkernel-apiserver.md`](../docs/unkernel-apiserver.md) — spike status, pins, out of scope  
- [`packages/unkernel-spike/boot-apiserver.mjs`](../packages/unkernel-spike/boot-apiserver.mjs) — executable spike  
- [`plans/kubelet-sequencing.md`](./kubelet-sequencing.md) — locked runtime + build order  
- [`plans/inter-tab-lan.plan.md`](./inter-tab-lan.plan.md) — Shape B architecture  
- `plans/fabric-shape-b-build.plan.md` — fabric milestones (Project plans store; repo when landed)  
- [`docs/registry-proxy.md`](../docs/registry-proxy.md) / `packages/registry-proxy` — pull path  
- [`docs/cluster-ui-mockup.html`](../docs/cluster-ui-mockup.html) / [`docs/node-tab.html`](../docs/node-tab.html) — Play/Stop UX  
- [portainer/kubesolo](https://github.com/portainer/kubesolo) — single-node; no kube-scheduler (`NodeSetter`); no clustering  

## Status

| Item | State |
| --- | --- |
| Loopback KubeSolo spike | **On `main`** |
| This BUILD plan | **In repo**; CP-v0 implementing |
| M0 stay-up + pin manifest | **Done** (`cp/manifest.json`, `createCpGuest`, `APISERVER_STAY_UP`) |
| M1 browser Infra CP boot/stop | **Done** (`/cp.html`, `CP_BROWSER_BOOT_OK`) |
| M2 Play/Stop lifecycle | **Done** for CP + interim worker stub (`CP_PLAY_STOP_OK`) |
| M3 kubelet join | **Deferred** — needs fabric TCP and/or k3s |
| M4 KubeSolo → k3s decision | **Chosen:** stay KubeSolo for CP-v0; **k3s before multi-worker** (`SCHEDULER_PATH_CHOSEN`) |
| M5 registry-proxy pull | **Deferred** — needs CRI runtime |
| Fabric-v0 | Separate plan; required for cross-tab join |
