# unkube registry-proxy

Thin Cloudflare Worker that proxies **anonymous OCI Distribution pulls** for browser embeds (GitHub/GitLab Pages). Adds CORS and optional blob digest verification. Same code runs locally via Wrangler — no Cloudflare account secrets required for `wrangler dev`.

## Path shape

```
GET /v2/                                          # ping + allowlist
GET /v2/<registry>/<name>/manifests/<ref>
GET /v2/<registry>/<name>/blobs/sha256:<hex>
GET /v2/<registry>/<name>/tags/list
OPTIONS …                                        # CORS preflight
```

Allowlisted `<registry>` values (v1):

| Alias | Upstream |
| --- | --- |
| `docker.io` | `registry-1.docker.io` |
| `registry-1.docker.io` | `registry-1.docker.io` |
| `ghcr.io` | `ghcr.io` |
| `quay.io` | `quay.io` |
| `registry.k8s.io` | `registry.k8s.io` |

Arbitrary hosts are rejected (no SSRF). Client `Authorization` is never forwarded — public anonymous pulls only. Anonymous Bearer token challenges are followed only for allowlisted auth hosts (`auth.docker.io`, and the registry hosts above).

## CORS

When `Origin` matches, it is reflected:

- `*.github.io` / `github.io`
- `*.gitlab.io` / `gitlab.io`
- `localhost` / `127.0.0.1` (any port)

`OPTIONS` returns `204` with the same CORS headers. Methods: `GET`, `HEAD`, `OPTIONS`.

## Digest verification

If the request path includes `/blobs/sha256:<64-hex>`, the Worker buffers the upstream body, computes SHA-256, and returns **502** on mismatch. Matching responses set `Docker-Content-Digest`.

## Isomorphic layout (localhost ↔ Cloudflare)

Same URL shape everywhere: **same-origin `/v2/…`**.

| Environment | Static site | Registry API |
| --- | --- | --- |
| Local | Vite `http://127.0.0.1:5177` | Vite proxies `/v2` → `wrangler dev` `:8787` |
| Cloudflare | Pages (or static assets) | Worker route `/v2/*` on the **same host** |

Browser code must use relative `/v2` (see `packages/unkernel-spike/cp/registry-url.js`), never hard-code `:8787`.

### Guest pulls (containerd / kubelet)

Wisp egress stays stubbed. Guest pulls use unkernel **fetchRoutes** on the wisp backend:

1. Host maps synthetic DNS `unkube-registry` → page origin (`http://127.0.0.1:5177` locally).
2. Guest `hosts.toml` (under `/etc/containerd/certs.d/<registry>/`) points each allowlisted registry at `http://unkube-registry/v2/<registry>` with `override_path = true`.
3. Plain HTTP from guest is answered by the browser worker’s `fetch()` of same-origin `/v2/…` (Vite → wrangler / CF Worker).

Markers: `REGISTRY_BRIDGE_PING_OK`, `REGISTRY_MIRROR_OK`, `REGISTRY_PULL_OK`, optionally `LIVE_PULL_POD_RUNNING`.

**KubeSolo Streaming gap:** guest `ctr images pull` fails with `unknown service containerd.services.streaming.v1.Streaming`. Live path is: browser/host fetches via isomorphic `/v2` → OCI tar on `/mnt/host/images/live-*.tar` → guest `ctr images import --local` (same as preload). Guest HTTP to `unkube-registry` (`198.51.100.1` via fetchRoutes) still proves the thin proxy bridge.

**Wisp stub noise (expected):** console lines like `wss://127.0.0.1:9/ failed` and `wisp server unavailable` are normal — egress is stubbed on purpose. They do **not** block `REGISTRY_PULL_OK` (host `/v2` path).

Preload tars (`npm run images:ensure` → `ctr images import --local`) remain the durable offline / IfNotPresent fallback.

#### Deploy “any” public image

| Step | Detail |
| --- | --- |
| Allowlist | Image registry must be in the Worker allowlist (`docker.io`, `ghcr.io`, `quay.io`, `registry.k8s.io`, …). Private registries / client `Authorization` are **not** forwarded (v1 anonymous only). |
| Mirror | Boot writes `hosts.toml` for those aliases automatically (`cp/registry-bridge.js`). |
| Pull | `ctr -n k8s.io images pull --hosts-dir /etc/containerd/certs.d --platform linux/arm64 <ref>` or a Pod with `imagePullPolicy: Always`. |
| Digest | Prefer `@sha256:…` so blob GETs hit the Worker’s SHA-256 verify path. |
| Arch | Guest is **linux/arm64**; multi-arch indexes work when the index lists arm64. amd64-only images fail. |
| Streaming | KubeSolo containerd has no Streaming RPC — use host `/v2` fetch + `ctr import --local`, not `ctr pull`. |

## Local development

From this package directory:

```bash
cd ~/unkube/packages/registry-proxy
npm install
npm run dev          # wrangler dev → http://127.0.0.1:8787
```

In another terminal, Vite on `:5177` proxies `/v2` to that Worker. No Cloudflare login or secrets are needed for local `wrangler dev`.

### Smoke checks

Unit tests (no network):

```bash
npm test
```

Against a running `npm run dev` (in another terminal):

```bash
npm run smoke
# or: bash scripts/smoke-curl.sh [base-url]
```

Example curls:

```bash
curl -sS http://127.0.0.1:8787/v2/
curl -sSI -H 'Origin: https://demo.github.io' \
  http://127.0.0.1:8787/v2/docker.io/library/nginx/manifests/latest
```

## Deploy

```bash
npm run deploy       # requires `wrangler login` (or CI credentials) later
```

## Layout

```
src/index.ts      Worker entry
src/cors.ts       Origin allowlist + headers
src/upstream.ts   Host allowlist + path parse
src/auth.ts       Anonymous Bearer challenges
src/digest.ts     SHA-256 verify for blob URLs
test/             node:test unit tests
scripts/smoke-curl.sh
wrangler.toml
```
