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

Browser code must use relative `/v2` (see `packages/unkernel-spike/cp/registry-url.js`), never hard-code `:8787`. Guest containerd still needs preload or real Wisp egress to reach the proxy; preload tars are the durable offline path (`npm run images:ensure`).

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
