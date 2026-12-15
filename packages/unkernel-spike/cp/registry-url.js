/**
 * Isomorphic registry-proxy base URL.
 *
 * Local: Vite proxies `/v2` → wrangler `:8787` (same-origin as the static site).
 * Cloudflare: Pages + Worker route `/v2/*` on the same host.
 *
 * Always prefer a relative `/v2` path in browser code so localhost and CF match.
 */

/** Same-origin OCI Distribution API root (no trailing slash beyond /v2). */
export const REGISTRY_PROXY_PATH = "/v2";

/**
 * @param {{ origin?: string, env?: Record<string, string | undefined> }} [opts]
 * @returns {string} Absolute base like `http://127.0.0.1:5177/v2` or `https://app.example/v2`
 */
export function registryProxyBase(opts = {}) {
  const env = opts.env || (typeof process !== "undefined" ? process.env : {});
  if (env?.UNKUBE_REGISTRY_PROXY_URL) {
    return String(env.UNKUBE_REGISTRY_PROXY_URL).replace(/\/$/, "");
  }
  // Node ensure-images / smoke: hit wrangler directly when Vite isn't the caller.
  if (env?.UNKUBE_REGISTRY_PROXY_DIRECT) {
    return String(env.UNKUBE_REGISTRY_PROXY_DIRECT).replace(/\/$/, "");
  }
  if (typeof location !== "undefined" && location?.origin) {
    return `${location.origin}${REGISTRY_PROXY_PATH}`;
  }
  if (opts.origin) {
    return `${String(opts.origin).replace(/\/$/, "")}${REGISTRY_PROXY_PATH}`;
  }
  // Host-side default: wrangler dev (Vite proxies the same path for the browser).
  return "http://127.0.0.1:8787/v2";
}

/**
 * Build a proxied OCI URL: /v2/<registry>/<name>/manifests|blobs|tags/…
 * @param {string} registry e.g. docker.io
 * @param {string} name e.g. coredns/coredns
 * @param {"manifests"|"blobs"|"tags"} kind
 * @param {string} ref digest or tag (or "list" for tags)
 * @param {string} [base]
 */
export function registryProxyUrl(registry, name, kind, ref, base = registryProxyBase()) {
  const root = base.replace(/\/$/, "");
  const path = `${registry}/${name}/${kind}/${ref}`.replace(/\/+/g, "/");
  return `${root}/${path}`;
}
