/**
 * Browser/host live pull via isomorphic `/v2` → OCI tar bytes for guest
 * `ctr images import --local`.
 *
 * KubeSolo's containerd omits Streaming RPC, so `ctr images pull` fails with
 * "unknown service …Streaming". Host fetch + import --local is the working
 * live path; guest HTTP to `unkube-registry` still proves the thin proxy
 * bridge (REGISTRY_BRIDGE_PING_OK).
 */

import { registryProxyBase } from "./registry-url.js";
import { LIVE_PULL_IMAGE } from "./registry-bridge.js";

const ACCEPT_LIST =
  "application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json";
const ACCEPT_MANIFEST =
  "application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json";

/**
 * @param {Uint8Array} data
 * @returns {Promise<string>} hex sha256
 */
async function sha256Hex(data) {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Minimal ustar writer (POSIX) for OCI layout trees.
 * @param {Array<{ name: string, data: Uint8Array }>} files
 * @returns {Uint8Array}
 */
export function buildUstarTar(files) {
  const encoder = new TextEncoder();
  const chunks = [];

  function pad512(n) {
    return (512 - (n % 512)) % 512;
  }

  function oct(num, width) {
    const s = num.toString(8);
    if (s.length > width - 1) throw new Error(`octal overflow ${num}`);
    return s.padStart(width - 1, "0") + "\0";
  }

  for (const { name, data } of files) {
    if (name.length > 100) throw new Error(`tar name too long: ${name}`);
    const header = new Uint8Array(512);
    const nameBytes = encoder.encode(name);
    header.set(nameBytes, 0);
    header.set(encoder.encode(oct(0o644, 8)), 100); // mode
    header.set(encoder.encode(oct(0, 8)), 108); // uid
    header.set(encoder.encode(oct(0, 8)), 116); // gid
    header.set(encoder.encode(oct(data.byteLength, 12)), 124); // size
    header.set(encoder.encode(oct(Math.floor(Date.now() / 1000), 12)), 136);
    header.set(encoder.encode("        "), 148); // checksum placeholder
    header[156] = "0".charCodeAt(0); // regular file
    header.set(encoder.encode("ustar\0"), 257);
    header.set(encoder.encode("00"), 263);

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    const checksum = oct(sum, 8);
    header.set(encoder.encode(checksum), 148);
    header[155] = 32; // trailing space per ustar

    chunks.push(header);
    chunks.push(data);
    const pad = pad512(data.byteLength);
    if (pad) chunks.push(new Uint8Array(pad));
  }

  // Two zero blocks end the archive.
  chunks.push(new Uint8Array(1024));

  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/**
 * Pull an allowlisted image through the registry-proxy into an OCI tar.
 * @param {{
 *   registry?: string,
 *   name?: string,
 *   ref?: string,
 *   tags?: string[],
 *   platform?: { os: string, architecture: string },
 *   proxyBase?: string,
 *   log?: (m: string) => void,
 * }} [opts]
 */
export async function liveProxyPullToOciTar(opts = {}) {
  const log = opts.log || ((m) => console.log(`[live-pull] ${m}`));
  const registry = opts.registry || "docker.io";
  const name = opts.name || "library/busybox";
  const ref = opts.ref || "1.36.1";
  const tags = opts.tags || [
    LIVE_PULL_IMAGE.ref,
    `docker.io/library/busybox:1.36.1`,
    "busybox:1.36.1",
  ];
  const platform = opts.platform || { os: "linux", architecture: "arm64" };
  const base = (opts.proxyBase || registryProxyBase()).replace(/\/$/, "");

  /** @type {Map<string, Uint8Array>} */
  const blobMap = new Map();

  async function getJson(url, accept) {
    const res = await fetch(url, { headers: { Accept: accept } });
    if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    return { buf, json: JSON.parse(new TextDecoder().decode(buf)) };
  }

  async function fetchBlob(digest) {
    const hex = digest.replace(/^sha256:/, "");
    const url = `${base}/${registry}/${name}/blobs/sha256:${hex}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`blob ${digest} → HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const sum = await sha256Hex(buf);
    if (sum !== hex) throw new Error(`blob digest mismatch for ${digest}`);
    blobMap.set(hex, buf);
    return buf.byteLength;
  }

  const listUrl = `${base}/${registry}/${name}/manifests/${ref}`;
  log(`live proxy pull ${registry}/${name}:${ref} via ${base}`);
  let { buf: topBuf, json: top } = await getJson(listUrl, ACCEPT_LIST);

  let manifestDigest;
  let manifestBuf;
  let manifestJson;

  const isList =
    top.mediaType?.includes("manifest.list") ||
    top.mediaType?.includes("image.index") ||
    Array.isArray(top.manifests);

  if (isList) {
    const match =
      (top.manifests || []).find(
        (m) =>
          m.platform?.architecture === platform.architecture &&
          (m.platform?.os || "linux") === platform.os &&
          !m.platform?.variant,
      ) ||
      (top.manifests || []).find(
        (m) =>
          m.platform?.architecture === platform.architecture &&
          (m.platform?.os || "linux") === platform.os,
      );
    if (!match) {
      throw new Error(
        `no ${platform.os}/${platform.architecture} in ${registry}/${name}:${ref}`,
      );
    }
    manifestDigest = match.digest;
    const man = await getJson(
      `${base}/${registry}/${name}/manifests/${manifestDigest}`,
      ACCEPT_MANIFEST,
    );
    manifestBuf = man.buf;
    manifestJson = man.json;
  } else {
    manifestJson = top;
    manifestBuf = topBuf;
    manifestDigest = `sha256:${await sha256Hex(manifestBuf)}`;
  }

  const manHex = manifestDigest.replace(/^sha256:/, "");
  blobMap.set(manHex, manifestBuf);
  await fetchBlob(manifestJson.config.digest);
  for (const layer of manifestJson.layers || []) {
    log(`  layer ${layer.digest} (${layer.size} B)`);
    await fetchBlob(layer.digest);
  }

  const mediaType =
    manifestJson.mediaType ||
    "application/vnd.docker.distribution.manifest.v2+json";
  const index = {
    schemaVersion: 2,
    mediaType: "application/vnd.oci.image.index.v1+json",
    manifests: tags.map((tag) => ({
      mediaType,
      digest: manifestDigest,
      size: manifestBuf.byteLength,
      annotations: {
        "org.opencontainers.image.ref.name": tag,
      },
    })),
  };

  const enc = new TextEncoder();
  /** @type {Array<{ name: string, data: Uint8Array }>} */
  const files = [
    { name: "oci-layout", data: enc.encode(JSON.stringify({ imageLayoutVersion: "1.0.0" })) },
    { name: "index.json", data: enc.encode(JSON.stringify(index)) },
  ];
  for (const [hex, data] of blobMap) {
    files.push({ name: `blobs/sha256/${hex}`, data });
  }

  const tar = buildUstarTar(files);
  log(
    `live OCI tar ${tar.byteLength} B digest=${manifestDigest} tags=${tags.join(",")}`,
  );
  return {
    tar,
    manifestDigest,
    tags,
    file: "live-busybox.tar",
    ref: tags[0],
  };
}
