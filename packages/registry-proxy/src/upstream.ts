/** Allowlisted public registry hosts (v1: anonymous pulls only). */

export type Upstream = {
  /** Hostname clients use in the proxy path (e.g. docker.io). */
  alias: string;
  /** Actual registry API host. */
  host: string;
};

const UPSTREAMS: Upstream[] = [
  { alias: "docker.io", host: "registry-1.docker.io" },
  { alias: "registry-1.docker.io", host: "registry-1.docker.io" },
  { alias: "ghcr.io", host: "ghcr.io" },
  { alias: "quay.io", host: "quay.io" },
  { alias: "registry.k8s.io", host: "registry.k8s.io" },
];

const BY_ALIAS = new Map(UPSTREAMS.map((u) => [u.alias.toLowerCase(), u]));

/** Auth token endpoints used for anonymous Bearer challenges (allowlisted). */
const AUTH_HOSTS = new Set([
  "auth.docker.io",
  "ghcr.io",
  "quay.io",
  "registry.k8s.io",
]);

export function resolveUpstream(alias: string): Upstream | null {
  const key = alias.trim().toLowerCase();
  if (!key || key.includes("/") || key.includes(":") || key.includes("\\")) {
    return null;
  }
  return BY_ALIAS.get(key) ?? null;
}

export function isAllowlistedAuthHost(hostname: string): boolean {
  return AUTH_HOSTS.has(hostname.trim().toLowerCase());
}

export function listUpstreamAliases(): string[] {
  return [...new Set(UPSTREAMS.map((u) => u.alias))];
}

/**
 * Proxy path shape:
 *   /v2/<registry>/<name>/manifests/<ref>
 *   /v2/<registry>/<name>/blobs/<digest>
 *   /v2/<registry>/<name>/tags/list
 *   /v2/  (ping)
 */
export type ParsedProxyPath =
  | { kind: "ping" }
  | {
      kind: "oci";
      registry: string;
      /** Remaining OCI path after /v2/<registry>/ — e.g. library/nginx/manifests/latest */
      ociPath: string;
      digestInUrl: string | null;
    };

const DIGEST_RE = /\/blobs\/(sha256:[a-f0-9]{64})\b/i;

export function parseProxyPath(pathname: string): ParsedProxyPath | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/v2" || path === "/v2/") {
    return { kind: "ping" };
  }

  if (!path.startsWith("/v2/")) {
    return null;
  }

  const rest = path.slice("/v2/".length);
  const slash = rest.indexOf("/");
  if (slash <= 0) {
    return null;
  }

  const registry = rest.slice(0, slash);
  const ociPath = rest.slice(slash + 1);
  if (!registry || !ociPath) {
    return null;
  }

  // Only forward known OCI Distribution pull subpaths.
  if (
    !/^(?:[^/]+\/)+manifests\/[^/]+$/.test(ociPath) &&
    !/^(?:[^/]+\/)+blobs\/sha256:[a-fA-F0-9]{64}$/.test(ociPath) &&
    !/^(?:[^/]+\/)+tags\/list$/.test(ociPath)
  ) {
    return null;
  }

  const digestMatch = ociPath.match(DIGEST_RE);
  return {
    kind: "oci",
    registry,
    ociPath,
    digestInUrl: digestMatch ? digestMatch[1]!.toLowerCase() : null,
  };
}

export function upstreamUrl(host: string, ociPath: string, search: string): string {
  const q = search && search !== "?" ? search : "";
  return `https://${host}/v2/${ociPath}${q}`;
}
