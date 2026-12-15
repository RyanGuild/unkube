# Spike artifacts (gitignored binaries)

- `alpine.erofs` — unkernel Alpine distro (0.3.0-261211-8c60aa6), SHA-256 `562fe5903b78ff621cb06ba89c16a07a62eb951fbbad3a2873975a09541c28bc`
- `kubesolo-v1.3.2-linux-arm64-musl.tar.gz` — Portainer KubeSolo v1.3.2 musl arm64
- `kubesolo` — extracted binary (static)
- `curl` — static aarch64 musl curl 8.24.0 (apiserver mTLS probes)
- `ctr` — static aarch64 ctr 2.3.7 (image preload import)

KubeSolo archive SHA-256: `6cb413ae5631f0c2cccc6c4ea36c627a5e5050415eb5c0fb92ef500a6cc9fb0e`
curl binary SHA-256: `da4d3e5d72771f45c864a72fb90c4bbd283339acd5a113a08066de74821c7da4`
ctr binary SHA-256: `e7c8bf0a466f125e3807dcdef5684a4aa98d4315b6356cf1736bb9699e13d755`

Run `npm run artifacts:ensure` before browser CP boot (serves via Vite `/artifacts/`).
Alpine must be same-origin: COEP `require-corp` blocks GitHub release fetches (no CORP/ACAO).
Also run `npm run images:ensure` for pause/coredns/nginx preload tars.
