/** Verify OCI content digests (sha256:…). */

const SHA256_HEX = /^sha256:([a-f0-9]{64})$/i;

function bytesToHex(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i]!.toString(16).padStart(2, "0");
  }
  return hex;
}

export function parseSha256Digest(digest: string): string | null {
  const m = digest.trim().match(SHA256_HEX);
  return m ? `sha256:${m[1]!.toLowerCase()}` : null;
}

export async function sha256Digest(data: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return `sha256:${bytesToHex(hash)}`;
}

/**
 * If expectedDigest is set, buffer the body, verify, and return a new Response
 * with the verified body. Rejects with null body + mismatch flag via throw.
 */
export async function verifyBlobResponse(
  response: Response,
  expectedDigest: string | null,
): Promise<{ response: Response; verified: boolean }> {
  if (!expectedDigest) {
    return { response, verified: false };
  }

  const expected = parseSha256Digest(expectedDigest);
  if (!expected) {
    throw new DigestError("invalid digest in URL");
  }

  const buf = await response.arrayBuffer();
  const actual = await sha256Digest(buf);
  if (actual !== expected) {
    throw new DigestError(`digest mismatch: expected ${expected}, got ${actual}`);
  }

  const headers = new Headers(response.headers);
  headers.set("Docker-Content-Digest", expected);
  headers.delete("Content-Encoding");
  headers.set("Content-Length", String(buf.byteLength));

  return {
    response: new Response(buf, {
      status: response.status,
      statusText: response.statusText,
      headers,
    }),
    verified: true,
  };
}

export class DigestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DigestError";
  }
}
