---
name: Shape B fabric BUILD plan
overview: Executable build plan for the L3 inter-tab fabric — owned no_std ring crate, SharedWorker JS demux first, SAB rings with WS fallback, unkernel netTunnel plumb — grounded in plans/inter-tab-lan.plan.md. Plan only; do not implement from this doc alone until a spike is kicked off.
status: fabric-v0-in-progress
depends_on:
  - plans/inter-tab-lan.plan.md
  - plans/kubelet-sequencing.md
locked:
  - Shape B (L3 netTunnel + ring fabric); Shape A is a non-goal
  - Owned #![no_std] Rust ring crate (wasm32); demux JS first
  - SAB-first data path; WS same framing as fallback
  - BroadcastChannel never carries payload packets
---

# Shape B fabric — BUILD plan

Architecture and locked decisions live in [`plans/inter-tab-lan.plan.md`](./inter-tab-lan.plan.md). This document is the build order; implementation lives in `packages/fabric-rings` + `packages/fabric-hub` (see [`docs/fabric-v0-spike.md`](../docs/fabric-v0-spike.md)).

## North star

Two same-origin node tabs, each running unkernel, exchange **IPv4 packets** over a SharedWorker-routed fabric so guest TCP (and UDP) work by LAN IP — without a host-side L4 splice.

```
guest Linux stack
    │ netTunnel (LAN CIDR)
    ▼
tab host adapter ── SAB ring / WS ──► SharedWorker (JS demux)
                                          │ dest-IP → peer ring
                                          ▼
peer tab host adapter ──► peer netTunnel ──► peer guest
```

**Acceptance for “fabric works” (post–fabric-v0):** guest A listens; guest B connects by `10.250.x.y`; bytes cross the fabric. Stretch: CoreDNS UDP dig (see architecture plan).

## Locked constraints (do not reopen)

| Constraint | Build implication |
| --- | --- |
| Shape B only | Implement `netTunnel` + packet rings; no `NetBackend` L4 LAN |
| Own `#![no_std]` ring crate | New package under `packages/` (see naming Q); not “just Atomics in JS” |
| Demux JS first | SharedWorker router is TypeScript/JS reading/writing rings; Rust forwarder is later optional |
| SAB-first, WS fallback | Same length-prefixed IPv4 framing on both transports |
| Separate from unkernel internal rings | Do not overload unkernel `worker-shared` / console SAB |
| Same-origin + COOP/COEP | Required for SAB; Vite spike already has headers — keep them |

## Package / layout sketch (proposed)

Concrete paths are proposals until the spike lands; adjust names in M0 if preferred.

| Path | Role |
| --- | --- |
| `packages/fabric-rings/` (crate name TBD: `unkube-rings` / `fabric-rings`) | `#![no_std]` SPSC ring + frame helpers; native tests; `wasm32-unknown-unknown` + thin JS glue |
| `packages/fabric-hub/` or under spike | SharedWorker script: node registry, IP assign, JS demux loop |
| `packages/unkernel-spike/` (extend) | Host tunnel adapter, COOP/COEP pages, two-tab smoke HTML, WS fallback path |
| `plans/inter-tab-lan.plan.md` | Architecture source of truth |
| This file | Build order + spike checklist |

Monorepo note: ring crate may use its own `Cargo.toml` + `package.json` (wasm-pack / `wasm-bindgen` or raw exports — decide in M0). Prefer keeping wasm build artifacts gitignored with a documented `npm run build:wasm` (or Cargo) script.

## Milestones

### M0 — Scaffold & ABI freeze (no unkernel yet)

**Goal:** Ring crate exists, layout documented, unit tests pass on a non-SAB backend.

1. Create crate skeleton: `#![no_std]`, `core::sync::atomic` head/tail, power-of-two capacity.
2. Define **control block** layout (document as a table in crate `README` / `LAYOUT.md`):
   - magic / version
   - capacity (bytes of payload region)
   - head, tail (atomics; memory order documented)
   - flags
   - drop / overrun counters
   - optional sequence / generation for reconnect
3. Define **frame format**: length-prefixed blob (u16 or u32 BE/LE — pick one and freeze); payload = raw IPv4 packet (or Ethernet if spike chooses L2; default **IPv4** per architecture plan).
4. API sketch: `RingWriter::try_push(&[u8])`, `RingReader::try_pop(&mut [u8]) -> Option<usize>`; reject oversize; increment drops when full.
5. Test backend: plain `Vec<u8>` / static buffer with the same layout (no browser).
6. Document JS ownership: page/SharedWorker allocates `SharedArrayBuffer`, passes pointer + len into wasm; both sides load the **same** wasm module.

**Exit:** `cargo test` (or equivalent) green on host; LAYOUT.md reviewed; no SharedWorker required yet.

### M1 — WASM + SAB smoke under COOP/COEP

**Goal:** Page and SharedWorker both push/pop frames on a shared SAB via the crate.

1. Build crate to `wasm32-unknown-unknown`; thin glue (`wasm-bindgen` **or** raw exports — choose one in this milestone and stick).
2. Vite (or spike server) serves:
   - page that constructs `SharedWorker`
   - SharedWorker script that imports the same wasm
   - headers: `COOP: same-origin`, `COEP: require-corp` (already in `packages/unkernel-spike/vite.config.js` — reuse / extend)
3. Gate: if `!crossOriginIsolated` or `typeof SharedArrayBuffer !== "function"`, fail clearly and skip SAB path.
4. Smoke: page writes N frames → worker reads; worker writes → page reads; assert byte equality + drop counter behavior when ring is full.

**Exit:** Manual or automated browser smoke notes; marker e.g. `FABRIC_RING_SAB_OK`.

### M2 — SharedWorker registry + JS demux (fabric-v0 hub)

**Goal:** Two “node” clients register, get LAN IPs, and IP packets route tab→SW→tab on rings.

1. Control protocol (messages over `MessagePort`, **not** BC for payloads):
   - `hello` / `register` → claim `tabId`, request LAN IP
   - `attach-rings` → transfer or share SAB handles (or recreate from known offsets if single big SAB)
   - `ready` / `goodbye`
2. Registry: `tabId → { lanIp, uplinkReader, downlinkWriter, state }`
3. IP assign policy (v0): static from SharedWorker, e.g. `10.250.0.1`, `10.250.1.1` under `10.250.0.0/16` (exact scheme open — see Qs).
4. Demux loop (JS):
   - poll/notify each uplink ring
   - parse IPv4 dest
   - lookup owner → `try_push` on that tab’s downlink
   - unknown dest → drop + counter (or optional flood later — **not** v0)
5. Optional: BroadcastChannel **announce only** (“node X online”); never frames.

**Exit:** Two plain pages (no unkernel) can send crafted IPv4 frames and see them arrive on the peer downlink (`FABRIC_DEMUX_OK`).

### M3 — WS fallback (same framing)

**Goal:** When SAB is unavailable, same packet API over WebSocket.

1. Frame codec shared with SAB path (length-prefixed IPv4).
2. SharedWorker or a same-origin relay accepts WS clients keyed by `tabId` / LAN IP.
3. Demux writes to WS sinks the same way it writes rings.
4. Auto-select: SAB if isolated; else WS; log which path.

**Exit:** Demux works with at least one client on WS (`FABRIC_WS_OK`); documented degradation path.

### M4 — unkernel `netTunnel` plumb (fabric-v0 guest path)

**Goal:** Real guest IP/TCP across two unkernel tabs via the fabric.

1. Pin unkernel version already used by spike (`packages/unkernel-spike`) and confirm **exact** host tunnel API (`netTunnel` or equivalent in that release).
2. Per node tab:
   - Egress `net`: stub / `wispBackend` / `directBackend` for non-LAN (offline stub OK for LAN-only proof)
   - LAN: tunnel claiming node address on `10.250.0.0/16`
3. Host adapter: every LAN-bound guest packet → uplink frame; every downlink frame → tunnel inject.
4. Guest boot script: configure tunnel iface IP, route `10.250.0.0/16` via tunnel, default via unkernel gateway for egress; record IP for kubelet `--node-ip` later.
5. Proof: guest A `nc -l` (or tiny HTTP); guest B connect by LAN IP.

**Exit:** `FABRIC_GUEST_TCP_OK` (or WS-fallback equivalent with notes). This is **fabric-v0 done**.

### M5 — CoreDNS stretch (post-v0, sequencing step 4)

**Goal:** Real CoreDNS over the fabric (architecture acceptance).

1. CoreDNS in CP/guest A; worker B `dig @<coredns-ip> …` (UDP preferred; `+tcp` backup).
2. Fail if resolution is host mock / BC-only / Wisp `198.18.0.0/15` placeholder.

**Exit:** Documented dig proof; feeds kubelet↔apiserver work in sequencing.

### M6 — Production hardening (after v0)

Not blocking fabric-v0:

- Ring sizing, QoS / extra ring pairs, metrics (drops, latency)
- Optional Rust demux / tcpip.js `bridge()` evaluation
- Pages deploy headers (COOP/COEP on Cloudflare Pages / embed hosts)
- SharedWorker URL layout so Infra + all `node-tab`s share one worker
- Reconnect / tab crash: regenerate rings, re-claim IP, drop stale registry entries
- Composition with registry-proxy + Wisp for pulls

## Spike: `fabric-v0` — step checklist

Use this as the implementation ticket body. Map to M0–M4.

### Preconditions

- [ ] Read `plans/inter-tab-lan.plan.md` + this plan
- [ ] Chrome/Edge with JSPI if involving unkernel browser boot; Node ≥24.20 arm64 for existing spikes
- [ ] Confirm `packages/unkernel-spike` Vite still serves COOP/COEP
- [ ] Decide crate name/path and wasm glue style (bindgen vs raw) — record in PR

### Steps (order)

1. **Scaffold ring crate** (`M0`)
   - Layout + length-prefixed push/pop
   - Host unit tests: empty, fill, wrap, oversize reject, drop on full
2. **Wasm + SAB smoke** (`M1`)
   - Build wasm; load in page + SharedWorker
   - Assert `crossOriginIsolated`
   - Bidirectional frame echo
3. **Hub registry + JS demux** (`M2`)
   - Two client pages; IP assign; dest-IP route
   - Counters for drops / unknown dest
4. **WS fallback** (`M3`) — can parallelize after framing exists; must share codec with SAB
5. **unkernel tunnel** (`M4`)
   - Discover/pin tunnel API against spiked unkernel version
   - Two node tabs; guest TCP by LAN IP
6. **Write spike notes** under `docs/` or `internal/` (implementer’s choice per Project norms): markers, commands, known gaps
7. **Stretch only if time:** CoreDNS dig (`M5`)

### Explicitly out of scope for fabric-v0

- Shape A L4 `NetBackend` LAN
- Full soft-switch / tcpip.js / SoftEther
- Full kubelet, flannel/VXLAN, scheduler, registry pulls
- BroadcastChannel as data path
- Moving demux into Rust

### Done when

- [ ] Ring crate tests green
- [ ] SAB tab↔SharedWorker frame path works under COOP/COEP **or** WS path documented as the only available path in the environment
- [ ] JS demux routes by dest IP between two clients
- [ ] Guest A ↔ B TCP by LAN IP (`FABRIC_GUEST_TCP_OK`) **or** blocker filed with exact unkernel API gap
- [ ] Spike notes list UDP dig status (done / skipped / blocked)

## COOP / COEP checklist

SharedArrayBuffer needs cross-origin isolation. Treat this as a first-class workstream, not a footnote.

### Headers (dev)

Already in `packages/unkernel-spike/vite.config.js`:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

Keep these for any fabric spike server. Alternative: `COEP: credentialless` only after verifying unkernel wasm/assets still yield SAB.

### Headers (prod / Pages)

When serving Infra + node tabs from Cloudflare Pages (or similar):

- [ ] Same COOP/COEP on HTML and on SharedWorker script responses
- [ ] unkernel `.wasm` / JS chunks same-origin **or** CORP (`Cross-Origin-Resource-Policy: cross-origin`) if ever cross-origin
- [ ] No third-party scripts without CORP (analytics, fonts CDNs) — prefer self-host
- [ ] Preview vs production URL: SharedWorker is scoped by origin **and** script URL path — Infra and node tabs must share the worker constructor URL

### Runtime gates (every client)

```js
const sabOk =
  globalThis.crossOriginIsolated === true &&
  typeof SharedArrayBuffer === "function";
// if (!sabOk) → WS-only mode + visible banner/log
```

### Verification matrix

| Check | Where |
| --- | --- |
| `crossOriginIsolated === true` | Infra page, node tab, (worker via postMessage probe) |
| SAB allocate + Atomics | Ring attach path |
| SharedWorker connects from Infra **and** node-tab | Same origin + same worker URL |
| Isolation breaks when header missing | Negative test / documented |

### Failure modes to document in spike notes

- Missing COEP → no SAB → must use WS
- Mixed content / nested iframe without isolation
- Asset blocked under `require-corp`
- Multiple worker URLs → split fabrics (nodes cannot see each other)

## Tests

### Ring crate (M0+) — required

| Case | Expect |
| --- | --- |
| push/pop one frame | payload equal |
| wrap-around at power-of-two capacity | no corruption |
| oversize frame | reject; ring unchanged |
| full ring | `try_push` fails; drop counter++ |
| concurrent SPSC (native threads or loom if practical) | no UB; optional stress |
| version/magic mismatch | refuse attach |

Prefer `no_std`-friendly tests on Vec/static backend so CI does not need a browser.

### Hub demux (M2+) — required

| Case | Expect |
| --- | --- |
| A→B known dest IP | frame on B downlink |
| Unknown dest | drop + counter |
| Register / unregister | no route to dead tab; no leak of SAB handles |
| Full downlink | drop policy honored (UDP-friendly) |

Can start as Node unit tests with fake ring buffers; browser e2e later.

### Browser / Vite smoke (M1, M4)

| Marker | Meaning |
| --- | --- |
| `FABRIC_RING_SAB_OK` | SAB echo via crate |
| `FABRIC_DEMUX_OK` | Two pages, JS demux |
| `FABRIC_WS_OK` | WS path |
| `FABRIC_GUEST_TCP_OK` | unkernel A↔B TCP by LAN IP |
| `FABRIC_COREDNS_OK` | dig over fabric (stretch) |

Automate where cheap (Playwright/puppeteer only if already in repo norms); otherwise scripted manual checklist in spike notes is acceptable for v0.

### Regression / non-goals

- Assert we never put payload bytes on BroadcastChannel (lint or code review checklist)
- Do not add Shape A splice tests as the LAN path

### CI suggestion (when implementation starts)

1. `cargo test` in ring crate on every PR touching fabric
2. Optional: wasm build job
3. Existing unkernel-spike Node boots remain independent (fabric not required for apiserver spike)

## Build order vs sequencing

From `plans/kubelet-sequencing.md`:

1. unkernel in one node tab — **done**
2. Minimal apiserver / CP — **spiked** (KubeSolo); cross-tab reachability open
3. **← fabric-v0 (this plan’s M0–M4)**
4. Real CoreDNS (M5)
5. CE runtime → Play/Stop → scheduler → registry-proxy pulls

Fabric unblocks kubelet registration to the CP guest over LAN IPs.

## Suggested PR / commit slicing (when implementing)

Keep plan PRs separate from code. For implementation later:

1. `packages/fabric-rings` + tests only  
2. SharedWorker hub + demux pages (no unkernel)  
3. WS fallback  
4. unkernel spike integration + guest proof  
5. Docs / markers  

Each slice should stay mergeable without requiring the next.

## Open questions

Carry-forward from architecture plan plus build-specific items. Resolve in spike notes or follow-up prefs; do not block M0–M2 on unkernel API if demux can be proven first.

### Must resolve before / during M4

1. **Exact unkernel tunnel hook** in the spiked package version (`netTunnel` name/signature) and how it composes with `wispBackend` / `directBackend` egress.
2. **Guest bring-up**: static IP from registry vs any DHCP fantasy — **prefer static** for kubelet `--node-ip`.

### Should resolve in M0–M2

3. **Crate name & path**: `packages/fabric-rings` vs `unkube-rings`; publish private vs path-only.
4. **Wasm glue**: `wasm-bindgen` vs raw exports; one wasm instance per context vs shared module caching.
5. **Ring topology (v0)**: one bidirectional uplink pair per node via SharedWorker only (recommended) vs early direct tab↔tab rings.
6. **Byte order / length field width** for frames (freeze in LAYOUT.md).
7. **Notify strategy**: Atomics.wait/notify vs rAF/polling vs MessagePort “kick” — pick something that works in SharedWorker.
8. **SharedWorker script URL** layout on Pages so Infra + all node tabs attach to one hub.

### Can defer past fabric-v0

9. **Hub demux evolution**: stay JS vs tiny Rust forwarder vs tcpip.js `bridge()` adapters.
10. **Where CoreDNS runs first**: static in CP guest vs Deployment once scheduler exists.
11. **Apiserver placement**: unkernel CP guest (current assumption) must have a fabric-routable LAN IP either way.
12. **Max frame size / MTU** and drop-vs-block under backpressure (TCP recovers; UDP drops).
13. **Multi-hop / flooding / ARP / IGMP** — not needed while dest-IP registry is authoritative.
14. **KubeSolo vs k3s** for later join/scheduler — orthogonal to fabric framing.

## Risks

| Risk | Mitigation |
| --- | --- |
| unkernel tunnel API missing / incomplete in pinned version | Prove demux without guests first; file precise API gap; temporary userspace packet injector only if unavoidable and documented as disposable |
| COOP/COEP breaks third-party or embed graph | Self-host assets; try `credentialless`; WS fallback |
| SharedWorker killed when last tab closes | Registry ephemeral by design; tabs re-register on boot |
| SAB + wasm debugging cost | Strong native crate tests; keep JS demux thin |
| Scope creep into soft-switch | Demux JS + dest-IP only until CoreDNS proof demands more |

## References

- [`plans/inter-tab-lan.plan.md`](./inter-tab-lan.plan.md) — architecture, Shape B lock, roles, CoreDNS acceptance
- [`plans/kubelet-sequencing.md`](./kubelet-sequencing.md) — build order; fake-TCP preference
- `preferences.md` (Project) — Shape B; owned no_std rings; demux JS first
- `packages/unkernel-spike` — Vite COOP/COEP; boot + apiserver spikes
- Prior art (reference only): [shmring](https://github.com/gofsd/shmring); soft-switch ideas in architecture plan (tcpip.js, wasmnet)

## Status

| Item | State |
| --- | --- |
| Architecture plan | On `main` (`inter-tab-lan.plan.md`) |
| This BUILD plan | On branch / PR with implementation |
| M0 ring crate | **Done** (`packages/fabric-rings`) |
| M1 SAB smoke | **Done** (`FABRIC_RING_SAB_OK`) |
| M2 JS demux | **Done** (`FABRIC_DEMUX_OK`) |
| M3 WS fallback | **Done** (`FABRIC_WS_OK`) |
| M4 guest TCP | Host `NetTunnel` adapter done; **guest TCP proof deferred** |
| M5 CoreDNS | Deferred (stretch) |
