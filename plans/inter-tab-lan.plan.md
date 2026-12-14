---
name: Inter-tab LAN (fake TCP for unkernel)
overview: Plan an L3 inter-tab LAN - unkernel netTunnel forwards IP packets over SharedWorker-routed SAB rings (WS fallback) so guests keep a full Linux TCP/UDP stack. Own a no_std Rust ring crate (wasm32) for ringbuffers; Shape B target; Shape A non-goal. BroadcastChannel alone is not the transport.
status: plan-only
depends_on:
  - plans/kubelet-sequencing.md
locked:
  - Separate browser tabs per node; unkernel boots real kubelets
  - Fake TCP via WebSockets and/or SharedArrayBuffer so real CoreDNS can run
  - Same-origin Pages/embeds; BroadcastChannel alone is not TCP
---

# Inter-tab LAN for unkernel guests

Plan only — do not implement from this doc alone. Aligns with `plans/kubelet-sequencing.md` and `preferences.md` (unkernel per worker tab; fake TCP over WS/SAB; CF registry-proxy for pulls).

## Goal

Give each unkernel guest a normal TCP/UDP path to other node tabs and to control-plane services so that:

- Real **CoreDNS** answers `*.svc.cluster.local` (no browser DNS mock)
- kubelet ↔ apiserver, ClusterIP / kube-proxy, and later CNI stay close to stock
- Infra page stays the control-plane / declaration surface; worker Play opens a real node tab

Guest-side networking stays Linux’s full IP stack (TCP and UDP). The **host** forwards **IP packets** between same-origin contexts over SAB rings / WS — not a host-side TCP splice per socket.

## Locked decisions (do not reopen)

| Decision | Implication |
| --- | --- |
| Separate tabs per node; unkernel boots real kubelets | Fabric must cross browsing contexts / event loops |
| Fake TCP via WS and/or SAB | Host fabric carries guest traffic (as L3 packets over rings); guests keep real `connect()`/`recvfrom()` |
| Same-origin Pages/embeds | Required for `SharedArrayBuffer` + SharedWorker; COOP/COEP isolation |
| BroadcastChannel alone ≠ TCP | BC may announce presence; it is not the reliable ordered stream for TCP payloads |

**Shape B (Ryan):** build the **L3 tunnel + ring fabric**, not an L4 `NetBackend` compromise. Packet forwarding gives TCP and UDP “for free” inside the guest; rings are cheap — allocate as many as needed (per node uplink, or split rings if we want isolation). Kubelets still only *need* TCP to boot; Shape B just does not paint us into a UDP corner.

## Roles: SharedWorker vs SharedArrayBuffer vs WebSocket

```
┌─────────────┐     SAB rings / WS      ┌──────────────────┐
│ Infra tab   │◄───────────────────────►│  SharedWorker    │
│ (CP UI)     │   control + routing     │  fabric hub      │
└─────────────┘                         │  node registry   │
                                        │  L3 packet route │
┌─────────────┐     SAB rings / WS      │  (IP in/out)     │
│ Node tab A  │◄───────────────────────►│                  │
│ unkernel    │                         └────────┬─────────┘
└─────────────┘                                  │
┌─────────────┐     SAB rings / WS               │
│ Node tab B  │◄─────────────────────────────────┘
│ unkernel    │
└─────────────┘
```

### SharedWorker (control plane of the fabric)

- **Owns** the node registry: tab id → LAN IP (e.g. `10.250.0.N` / `10.250.1.N`), readiness, ring handles.
- **Routes IP packets** by destination: tab A’s uplink frames destined for B’s LAN IP are written to B’s ring (or a SharedWorker-owned hop).
- Survives individual tab navigations better than a page-owned hub (until the last client disconnects).
- Does **not** terminate guest TCP/UDP; it is an L3 switch/router for the machine LAN.

BroadcastChannel (optional): ephemeral “I am node X” / discovery only. **Payload packets stay on SAB rings or WS** — never BC as the data path.

### SharedArrayBuffer (data path, same-origin)

- Cross-origin-isolated contexts only (`COOP` + `COEP` — see below).
- **Packet rings** (framed IP datagrams), not one ring per TCP socket. SPSC (or dual) rings with a small control block (head/tail, drop counters).
- **Allocate freely:** one uplink pair per node↔SharedWorker is the default; extra rings are fine if we later split control vs data, or isolate noisy peers. TCP vs UDP do **not** need separate rings — both are just IP payloads — but we *can* add rings anytime without redesign.
- Best fit for **tab ↔ SharedWorker** hot path (kubelet, DNS, apiserver, later VXLAN).
- unkernel already uses SAB for worker console/vsock/frames when available; LAN rings are a **separate** fabric concern (do not overload unkernel’s internal `worker-shared` rings).

### `no_std` Rust ring module (planned)

We should **own** the ringbuffer layer as a small `#![no_std]` Rust crate (e.g. `packages/fabric-rings` / `unkube-rings`), compiled to `wasm32-unknown-unknown` (+ thin `wasm-bindgen` glue for JS), rather than hand-rolling Atomics in JS or taking a hard dependency on a third-party ring as the ABI.

**Why `no_std`:**
- Same crate logic in browser WASM (SharedWorker + node tabs) and later native/Node tests without `std` / allocator assumptions in the hot path.
- Head/tail via `core::sync::atomic`; payload region is plain bytes — matches SAB’s Atomics model.
- Keeps the fabric ABI stable when the hub demux stays in JS or moves into Rust later.

**Crate responsibilities (v0):**
- Layout: control block (capacity, head, tail, flags, drop counters) + byte payload; power-of-two capacity; SPSC push/pop of **length-prefixed frames**.
- API: `RingWriter` / `RingReader` over an opaque shared buffer; JS allocates `SharedArrayBuffer`, passes pointer/len into wasm; both sides load the same module.
- Packet helper: push/pop one IPv4 (or Ethernet) frame; reject oversize; account drops when full (UDP-friendly).
- Tests: `no_std`-friendly unit tests on a plain `Vec`/static buffer backend; optional browser smoke under COOP/COEP.

**Out of crate (v0):** SoftEther-scale switch, ARP FDB, TCP state. Demux can stay JS initially; optional later feature: same crate grows a tiny L3 forwarder that reads many rings.

**Prior art:** [shmring](https://github.com/gofsd/shmring) proves SAB + `wasm32-unknown-unknown` SPSC works — use as reference, not as our ABI. We need unkube-specific frame layout and multi-ring registry hooks.

### WebSocket (fallback / remote-friendly)

- When SAB is unavailable (headers missing, browser quirks) or for tooling that attaches from another origin/process.
- Same **packet framing** as SAB rings (length-prefixed IPv4 frames), not a per-socket TCP proxy protocol.
- Optional local relay (dev) or same-origin page endpoint; egress to the internet still goes through Wisp / registry-proxy beside the LAN tunnel.

### Recommendation

**Shape B + SAB-first packet rings; WS as the same packet API when SAB is unavailable.** Do not invest in Shape A as the cluster LAN.

## How kwnet / unkernel hooks

Today’s spike logs `kwnet: no host network` until a backend is passed — expected.

unkernel networking (host side):

- Guest runs Linux TCP/IP; host supplies a **`net` backend** for egress (`wispBackend` / `directBackend` / custom).
- **LAN path:** `netTunnel` (Tailscale-style IP tunnel) — packets for the machine LAN CIDR enter/leave host code as raw IPv4 frames. That is the Shape B hook.
- `vm.connect()` / `vm.fetch()` (vsock) stay for host↔guest control HTTP if needed; they are **not** the inter-node LAN.
- Kin (tubernetes): same L3 idea over BroadcastChannel — we keep the tunnel, swap the bus to SAB/WS rings.

### Hook shapes

| Shape | What host implements | Verdict |
| --- | --- | --- |
| **B. L3 tunnel + fabric** | unkernel `netTunnel` (or equivalent): guest sends/receives IP for the LAN CIDR; host moves those packets over SAB/WS rings via SharedWorker | **Build this.** Guest TCP+UDP+listen stay stock; CNI/VXLAN/CoreDNS UDP work when the guest uses them; matches tubernetes LAN minus BC-as-bus |
| **A. Custom `NetBackend` (L4)** | `lookup` / `connect` / `udp` splice host streams per socket | **Non-goal.** Looks smaller, then taxes inbound listen, half-close, and every UDP feature separately |

Why A is a false economy: no natural guest `listen()` on the LAN, DNS/CNI UDP become bolt-ons, and kube-proxy/flannel never look like a real node. Rings are cheap — paying for L3 framing once is cheaper than re-solving UDP later.

**Plan default: Shape B** for spike and production fabric.

### Plumb sketch (Shape B)

1. Each node tab boots unkernel with:
   - **Egress** `net`: `wispBackend` / `policyBackend` (pulls via registry-proxy) for non-LAN traffic.
   - **LAN**: `netTunnel` (or the supported host tunnel hook) claiming the node’s address on `10.250.0.0/16` (or chosen CIDR). Packets to the LAN CIDR leave the guest stack into host code.
2. Host tunnel adapter:
   - Encapsulate each IPv4 packet as a framed blob on the node’s **uplink ring** (tab → SharedWorker).
   - SharedWorker demuxes by dest IP → owning tab; writes to that tab’s **downlink ring**.
   - Peer host injects packets back into the guest tunnel.
3. Guest bring-up (`boot` script): assign LAN IP on the tunnel iface, route `10.250.0.0/16` via it, keep default via unkernel gateway for egress. kubelet `--node-ip` = LAN IP.
4. **Inbound is free:** CoreDNS / apiserver / kubelet listen inside the guest; packets arrive on the tunnel like a NIC. No vsock inject hack for LAN services.
6. **UDP is free at L3:** CoreDNS UDP/53, later VXLAN, etc. are just more IP packets on the same rings. Optional: extra ring pairs for QoS — not required to “support UDP.”
7. **Still not BroadcastChannel** for payloads (tubernetes used BC; we use SAB/WS so ordering/backpressure match a NIC-ish fabric).

## CoreDNS proof (acceptance)

Prove **real CoreDNS**, not a JS DNS shim.

Minimum scenario:

1. Two contexts: Infra (or CP node tab) + one worker node tab, same origin, COOP/COEP on.
2. L3 fabric up; both guests have LAN IPs and routes via the tunnel.
3. CoreDNS runs in-guest listening on its LAN/Service IP port 53.
4. From the **worker guest**: `dig @<coredns-ip> kubernetes.svc.cluster.local` returns the Service ClusterIP (UDP path preferred; `dig +tcp` as fallback evidence).
5. Optional stretch: `wget`/`curl` that ClusterIP over guest TCP across the fabric.

Fail criteria: resolving only via host `lookup` mock without a CoreDNS process; BC-only “DNS”; Wisp placeholder `198.18.0.0/15` answers for cluster names; Shape A stream splice pretending to be DNS.

## COOP / COEP for SharedArrayBuffer

`SharedArrayBuffer` requires cross-origin isolation:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
```

(or `COEP: credentialless` where that is enough for the asset graph)

Implications for unkube:

- Infra, `node-tab`, SharedWorker script, and unkernel Wasm/assets must be **same-origin** (Pages/embeds), or CORP/CORS-compatible under COEP.
- Vite spike already sets these headers in `packages/unkernel-spike` — keep them for any LAN spike.
- Third-party scripts without CORP break the page; prefer self-host or `credentialless` after verifying unkernel still gets SAB.
- Smoke check: `crossOriginIsolated === true` and `typeof SharedArrayBuffer === "function"` before allocating rings; else WS-only mode.

## Sequence (happy path)

```mermaid
sequenceDiagram
  participant Infra as Infra tab
  participant SW as SharedWorker fabric hub
  participant TabA as Node tab A unkernel
  participant TabB as Node tab B unkernel
  participant CD as CoreDNS in guest on A

  Infra->>SW: connect and register CP
  Note over Infra,SW: COOP and COEP - prefer SAB rings
  TabA->>SW: register node, claim 10.250.0.1, attach uplink rings
  TabB->>SW: register node, claim 10.250.1.1, attach uplink rings
  TabA->>CD: boot CoreDNS listen on guest port 53

  TabB->>TabB: guest dig api.svc at 10.250.0.1
  TabB->>SW: IP packet on uplink ring to 10.250.0.1
  SW->>TabA: route packet onto TabA downlink ring
  TabA->>CD: tunnel inject into guest NIC stack
  CD-->>TabA: DNS response IP packet
  TabA-->>SW: uplink response packet
  SW-->>TabB: downlink to TabB
  TabB->>TabB: guest resolver returns ClusterIP

  Note over TabB,TabA: later kubelet and apiserver are more IP over the same rings
```

## WASM fabric in the SharedWorker?

**What the hub actually needs:** an L2 learning switch or tiny L3 forwarder that moves frames/packets between SAB rings. Guests already run Linux TCP/IP — putting a *second* full stack in the SharedWorker is usually the wrong layer (terminates sessions the guests should own).

| Project | What it is | Fit for unkube |
| --- | --- | --- |
| **[tcpip.js](https://github.com/chipmk/tcpip.js)** (lwIP → WASM, MIT, &lt;100KB) | Tun/Tap + **`bridge()`** virtual LAN; built for in-browser VMs | **Best OSS candidate** if we want a packaged soft-switch. Bridge N taps = machine LAN. I/O today is streams — would need a thin SAB-ring adapter (or use [shmring](https://github.com/gofsd/shmring) beside it). |
| **[wasmnet](https://github.com/backkem/wasmnet)** (`switch.wasm` / `router.wasm`, smoltcp) | Ethernet switch + router as WASM *components*; browser demo | Right *shape* (dumb backplane, packets are truth) but **simulator** (virtual time, WASI 0.3 composition) — not a drop-in SharedWorker live fabric. Steal ideas / maybe extract switch logic later. |
| **[Moonbeam](https://github.com/Night-N3twork/Moonbeam)** | Browser LAN + Wisp + soft IP forwarder / NAT (lwIP) | Closer to egress/gateway than multi-unkernel L3 switch; useful reference for Wisp + VM, not the hub. |
| **gVisor netstack → WASM** | Full Go userspace stack in workers (demos exist) | Heavy (Go runtime); overkill for “route IP to ring.” |
| **SoftEther Virtual Hub** | Real soft Ethernet switch | Not WASM-native; too big to compile into a little worker. |
| **shmring** | SAB SPSC rings in Rust/WASM | Solves **rings**, not switching — pair with tiny JS/Rust demux. |

**Recommendation:** prepare the **`no_std` ring crate first** (rings are the scarce correct abstraction). Do **not** block fabric-v0 on embedding a full soft-switch. Spike with trivial dest-IP (or dest-MAC) demux in the SharedWorker **on top of** that crate. If the switch grows (ARP, flooding, IGMP), evaluate **tcpip.js `bridge()`** *or* grow a tiny FDB forwarder in the same Rust/WASM module — still no TCP state in the hub.

## Open questions

1. **Exact unkernel tunnel hook** to pin (`netTunnel` / host tunnel API in the spiked package version) and how it composes with `wispBackend` egress.
2. **Ring topology**: default one bidirectional uplink per node via SharedWorker vs optional direct tab↔tab rings for hot pairs?
3. **Hub demux**: JS dest-IP/MAC forwarder on the `no_std` rings vs grow a tiny Rust/WASM forwarder in the same crate vs **tcpip.js bridge** adapters?
4. **Ring crate packaging**: crate name/path under unkube monorepo; `wasm-bindgen` vs raw exports; single wasm instance per context vs shared?
5. **Where CoreDNS runs first**: static process in CP unkernel guest vs Deployment once scheduler exists?
6. **Apiserver placement** (from sequencing): Infra SharedWorker Wasm vs unkernel CP guest — LAN IP must be routable either way.
7. **Multi-worker SharedWorker scope**: one SharedWorker per origin path — confirm Pages URL layout so Infra and all node tabs share it.
8. **Packet size / backpressure**: max frame on SAB rings, drop vs block policy when a peer tab is slow (guest retransmits TCP; UDP may drop).
9. **Guest DHCP vs static LAN IP**: static claim from SharedWorker registry is simpler for kubelet `--node-ip`.

## Recommended first spike

**Name:** `fabric-v0` — Shape B L3 LAN: `no_std` ring crate → SharedWorker demux → unkernel tunnel (WS fallback).

**In scope**

1. Scaffold **`#![no_std]` ring crate** (SPSC, length-prefixed frames, Vec/static test backend + wasm/SAB backend); load from page + SharedWorker under COOP/COEP.
2. SharedWorker: register two nodes; allocate LAN IPs; attach uplink/downlink rings via the crate (allocate more rings if useful).
3. Each node page: unkernel with **tunnel → rings** for `10.250.0.0/16` plus egress Wisp (stub ok offline).
4. Guest A runs a listener (e.g. `nc -l` or tiny HTTP); guest B connects by **LAN IP** — IP packets on the fabric.
5. Stretch: **CoreDNS** on A; `dig` from B (UDP); TCP dig as backup.

**Out of scope for the spike:** Shape A L4 backend, full soft-switch/tcpip.js, full kubelet, flannel/VXLAN bring-up, scheduler, registry pulls, BroadcastChannel as data path.

**Done when:** ring crate pushes/pops frames across tab↔SharedWorker SAB; guest A ↔ B IP/TCP by LAN IP works (or WS fallback documented); notes cover UDP dig if attempted.

## Build order tie-in

From `kubelet-sequencing.md`:

1. unkernel in one node tab — done (boot spike)
2. Minimal apiserver / CP
3. **← This plan: Shape B L3 fabric v0** (`no_std` rings + SharedWorker demux + netTunnel)
4. Real CoreDNS over that LAN
5. CE runtime → apply → Play/Stop → scheduler → registry-proxy pulls

## References

- `plans/kubelet-sequencing.md` — locked runtime/networking; build order
- `preferences.md` — unkernel + fake TCP + CF registry-proxy
- `internal/unkernel-boot-spike.md` — boot OK; `kwnet: no host network`; COOP/COEP already in Vite spike
- unkernel Network SDK: `net` backends for egress; `netTunnel` / tunnel packets for LAN; Wisp for pulls
- Kin: tubernetes LAN (L3 tunnel + BC) — same Shape B idea; **replace BC data path with SAB/WS rings**
- Soft-switch candidates: [tcpip.js](https://github.com/chipmk/tcpip.js) bridge (lwIP WASM); [wasmnet](https://github.com/backkem/wasmnet) switch component (sim)
- Ring prior art: [shmring](https://github.com/gofsd/shmring) (SAB SPSC wasm) — reference only; unkube owns a `no_std` ring crate
