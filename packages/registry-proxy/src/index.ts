import { fetchAnonymousToken, parseWwwAuthenticate } from "./auth.ts";
import { corsHeaders, mergeCors } from "./cors.ts";
import { DigestError, verifyBlobResponse } from "./digest.ts";
import {
  listUpstreamAliases,
  parseProxyPath,
  resolveUpstream,
  upstreamUrl,
} from "./upstream.ts";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
]);

const PASS_REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "user-agent",
];

export default {
  async fetch(request: Request): Promise<Response> {
    return handleRequest(request);
  },
};

export async function handleRequest(request: Request): Promise<Response> {
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(origin),
    });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return json(405, { error: "method not allowed" }, origin);
  }

  const url = new URL(request.url);
  const parsed = parseProxyPath(url.pathname);

  if (!parsed) {
    return json(
      404,
      {
        error: "not found",
        hint: "Use /v2/<registry>/<name>/manifests|blobs|tags/…",
        registries: listUpstreamAliases(),
      },
      origin,
    );
  }

  if (parsed.kind === "ping") {
    return json(
      200,
      {
        name: "unkube-registry-proxy",
        version: 1,
        registries: listUpstreamAliases(),
      },
      origin,
      { "Docker-Distribution-API-Version": "registry/2.0" },
    );
  }

  const upstream = resolveUpstream(parsed.registry);
  if (!upstream) {
    return json(
      403,
      {
        error: "registry not allowlisted",
        registries: listUpstreamAliases(),
      },
      origin,
    );
  }

  const target = upstreamUrl(upstream.host, parsed.ociPath, url.search);

  try {
    const upstreamRes = await fetchWithAnonymousAuth(target, request);
    const { response: verified } = await verifyBlobResponse(
      upstreamRes,
      parsed.digestInUrl,
    );

    const headers = filterResponseHeaders(verified.headers);
    const withCors = mergeCors(headers, origin);

    if (request.method === "HEAD") {
      return new Response(null, {
        status: verified.status,
        statusText: verified.statusText,
        headers: withCors,
      });
    }

    return new Response(verified.body, {
      status: verified.status,
      statusText: verified.statusText,
      headers: withCors,
    });
  } catch (err) {
    if (err instanceof DigestError) {
      return json(502, { error: err.message }, origin);
    }
    const message = err instanceof Error ? err.message : "upstream error";
    return json(502, { error: message }, origin);
  }
}

async function fetchWithAnonymousAuth(
  target: string,
  clientRequest: Request,
): Promise<Response> {
  const headers = buildUpstreamHeaders(clientRequest);

  let res = await fetch(target, {
    method: clientRequest.method === "HEAD" ? "GET" : clientRequest.method,
    headers,
    redirect: "follow",
  });

  if (res.status !== 401) {
    return res;
  }

  const challenge = parseWwwAuthenticate(res.headers.get("WWW-Authenticate"));
  if (!challenge) {
    return res;
  }

  const token = await fetchAnonymousToken(challenge);
  if (!token) {
    return res;
  }

  headers.set("Authorization", `Bearer ${token}`);
  res = await fetch(target, {
    method: clientRequest.method === "HEAD" ? "GET" : clientRequest.method,
    headers,
    redirect: "follow",
  });
  return res;
}

function buildUpstreamHeaders(clientRequest: Request): Headers {
  const headers = new Headers();
  for (const name of PASS_REQUEST_HEADERS) {
    const value = clientRequest.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Never forward client Authorization — v1 is public anonymous pulls only.
  if (!headers.has("Accept")) {
    headers.set(
      "Accept",
      [
        "application/vnd.oci.image.manifest.v1+json",
        "application/vnd.docker.distribution.manifest.v2+json",
        "application/vnd.docker.distribution.manifest.list.v2+json",
        "application/vnd.oci.image.index.v1+json",
        "application/json",
      ].join(", "),
    );
  }
  return headers;
}

function filterResponseHeaders(src: Headers): Headers {
  const out = new Headers();
  src.forEach((value, key) => {
    if (HOP_BY_HOP.has(key.toLowerCase())) return;
    out.set(key, value);
  });
  return out;
}

function json(
  status: number,
  body: unknown,
  origin: string | null,
  extra?: Record<string, string>,
): Response {
  const headers = mergeCors(
    new Headers({
      "Content-Type": "application/json; charset=utf-8",
      ...(extra ?? {}),
    }),
    origin,
  );
  return new Response(JSON.stringify(body, null, 2) + "\n", { status, headers });
}
