/**
 * Guest → isomorphic registry-proxy bridge (no live Wisp).
 *
 * unkernel wisp backends accept `routes`: plain HTTP to those host names is
 * answered with the host's fetch() (fetchRoutes). We map a single synthetic
 * host `unkube-registry` to the page origin so guest containerd can reach
 * same-origin `/v2` (Vite → wrangler locally; CF Worker in prod).
 *
 * Guest hosts.toml then points each allowlisted registry at
 * `http://unkube-registry/v2/<registry>` with override_path so OCI paths
 * match the proxy shape `/v2/<registry>/<name>/…`.
 */

/** Synthetic DNS name answered by fetchRoutes (HTTP only). */
export const REGISTRY_BRIDGE_HOST = "unkube-registry";

/**
 * Fake IPv4 unkernel fetchRoutes assigns to the first named route
 * (ROUTE_BASE+1 in unkernel net-fetch). Guest /etc/hosts should pin this
 * when stub Wisp DNS cannot resolve the name.
 */
export const REGISTRY_BRIDGE_IP = "198.51.100.1";

/** Registries that have matching hosts.toml + proxy allowlist entries. */
export const BRIDGE_REGISTRIES = [
  "docker.io",
  "registry-1.docker.io",
  "ghcr.io",
  "quay.io",
  "registry.k8s.io",
];

/**
 * Live-pull smoke image — intentionally NOT in artifacts/images preload.
 * Prefer digest so Worker blob SHA-256 verify runs on layer GETs.
 */
export const LIVE_PULL_IMAGE = {
  /** ctr / kubelet reference (tag form for readability in logs). */
  ref: "docker.io/library/busybox:1.36.1",
  /** Pin used for digest-path pulls when available. */
  digestRef:
    "docker.io/library/busybox@sha256:bd44eb136a95dcc8dc58995e43abc40a413f2e8e3d4a2aae6bccbe94686acb05",
  platform: "linux/arm64",
  podName: "unkube-live-busybox",
};

/**
 * Build wisp `routes` map for createKernel NetSpec.
 * @param {{ origin?: string }} [opts]
 * @returns {Record<string, string>}
 */
export function registryBridgeRoutes(opts = {}) {
  const origin = String(
    opts.origin ||
      (typeof location !== "undefined" && location?.origin) ||
      "http://127.0.0.1:5177",
  ).replace(/\/$/, "");
  return {
    [REGISTRY_BRIDGE_HOST]: origin,
  };
}

/**
 * containerd hosts.toml for one registry alias.
 * override_path keeps `/v2/<registry>` as the API root on the bridge host.
 * @param {string} registry
 */
export function hostsTomlForRegistry(registry) {
  const reg = String(registry).trim().toLowerCase();
  return `# unkube registry-proxy mirror (HTTP → host fetchRoutes → /v2)
server = "https://${reg}"

[host."http://${REGISTRY_BRIDGE_HOST}/v2/${reg}"]
  capabilities = ["pull", "resolve"]
  override_path = true
`;
}
