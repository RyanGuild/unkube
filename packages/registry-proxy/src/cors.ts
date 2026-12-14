/**
 * Reflect Origin when it matches Pages / local origins.
 * Patterns: *.github.io, *.gitlab.io, *.pages.dev, *.workers.dev,
 * localhost, 127.0.0.1 (any port).
 *
 * Isomorphic deploy: static site + this Worker share one origin in prod
 * (Pages + `/v2/*` route). Locally Vite proxies `/v2` → wrangler so the
 * browser still uses same-origin `/v2`.
 */

function hostAllowed(host: string): boolean {
  if (host === "localhost" || host === "127.0.0.1") {
    return true;
  }

  if (host === "github.io" || host.endsWith(".github.io")) {
    return true;
  }

  if (host === "gitlab.io" || host.endsWith(".gitlab.io")) {
    return true;
  }

  // Cloudflare Pages + Workers preview/custom hosts (cross-subdomain CORS).
  if (host === "pages.dev" || host.endsWith(".pages.dev")) {
    return true;
  }
  if (host === "workers.dev" || host.endsWith(".workers.dev")) {
    return true;
  }

  return false;
}

export function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return false;
  }

  return hostAllowed(url.hostname.toLowerCase());
}

export function corsHeaders(origin: string | null): Headers {
  const headers = new Headers();
  if (origin && isAllowedOrigin(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, HEAD, OPTIONS",
  );
  headers.set(
    "Access-Control-Allow-Headers",
    "Accept, Authorization, Content-Type, User-Agent",
  );
  headers.set("Access-Control-Expose-Headers", "Docker-Content-Digest, Content-Length, Content-Type, WWW-Authenticate");
  headers.set("Access-Control-Max-Age", "86400");
  return headers;
}

export function mergeCors(responseHeaders: Headers, origin: string | null): Headers {
  const out = new Headers(responseHeaders);
  const cors = corsHeaders(origin);
  cors.forEach((value, key) => {
    out.set(key, value);
  });
  return out;
}
