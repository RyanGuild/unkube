import { isAllowlistedAuthHost } from "./upstream.ts";

/**
 * Anonymous Bearer token fetch for OCI 401 WWW-Authenticate challenges.
 * Only contacts allowlisted auth hosts (no SSRF via crafted challenges).
 */

type Challenge = {
  realm: string;
  service?: string;
  scope?: string;
};

export function parseWwwAuthenticate(header: string | null): Challenge | null {
  if (!header) return null;
  const trimmed = header.trim();
  if (!/^Bearer\s+/i.test(trimmed)) return null;

  const params: Record<string, string> = {};
  const body = trimmed.replace(/^Bearer\s+/i, "");
  const re = /(\w+)="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    params[m[1]!.toLowerCase()] = m[2]!;
  }

  if (!params.realm) return null;
  return {
    realm: params.realm,
    ...(params.service !== undefined ? { service: params.service } : {}),
    ...(params.scope !== undefined ? { scope: params.scope } : {}),
  };
}

export async function fetchAnonymousToken(
  challenge: Challenge,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  let realmUrl: URL;
  try {
    realmUrl = new URL(challenge.realm);
  } catch {
    return null;
  }

  if (realmUrl.protocol !== "https:") {
    return null;
  }
  if (!isAllowlistedAuthHost(realmUrl.hostname)) {
    return null;
  }

  if (challenge.service) {
    realmUrl.searchParams.set("service", challenge.service);
  }
  if (challenge.scope) {
    realmUrl.searchParams.set("scope", challenge.scope);
  }

  const res = await fetchImpl(realmUrl.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    return null;
  }

  const data = (await res.json()) as { token?: string; access_token?: string };
  return data.token || data.access_token || null;
}
