/**
 * Reflect Origin when it matches Pages / local origins.
 * Patterns: *.github.io, *.gitlab.io, localhost, 127.0.0.1 (any port).
 */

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

  const host = url.hostname.toLowerCase();

  if (host === "localhost" || host === "127.0.0.1") {
    return true;
  }

  if (host === "github.io" || host.endsWith(".github.io")) {
    return true;
  }

  if (host === "gitlab.io" || host.endsWith(".gitlab.io")) {
    return true;
  }

  return false;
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
