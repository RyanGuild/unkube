/**
 * Preload pause + CoreDNS arm64 image tars into artifacts/images/ for guest
 * containerd import (IfNotPresent). Prefers the local registry-proxy
 * (isomorphic /v2 path); falls back to docker save when Docker is up.
 *
 *   UNKUBE_REGISTRY_PROXY_DIRECT=http://127.0.0.1:8787/v2 npm run images:ensure
 */
import { createHash } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import {
  access,
  mkdir,
  mkdtemp,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { registryProxyBase } from "./registry-url.js";
import preloadImages from "./preload-images.json" with { type: "json" };

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ARTIFACTS_DIR = path.join(__dirname, "..", "artifacts");
export const IMAGES_DIR = path.join(ARTIFACTS_DIR, "images");

const ACCEPT_LIST =
  "application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json,application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json";
const ACCEPT_MANIFEST =
  "application/vnd.oci.image.manifest.v1+json,application/vnd.docker.distribution.manifest.v2+json";

export const PRELOAD_IMAGES = preloadImages.images;

function log(msg) {
  console.log(`[cp-images] ${msg}`);
}

async function fileBigEnough(file, minBytes) {
  try {
    await access(file, fsConstants.R_OK);
    const st = await stat(file);
    return st.size >= minBytes;
  } catch {
    return false;
  }
}

async function dockerAvailable() {
  try {
    await execFileAsync("docker", ["info"], { timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {{ registry: string, name: string, ref: string, tags: string[], outFile: string, proxyBase: string, platform?: { os: string, architecture: string } }} opts
 */
async function pullViaProxyToOciTar(opts) {
  const {
    registry,
    name,
    ref,
    tags,
    outFile,
    proxyBase,
    platform = { os: "linux", architecture: "arm64" },
  } = opts;
  const base = proxyBase.replace(/\/$/, "");
  const tmp = await mkdtemp(path.join(os.tmpdir(), "unkube-oci-"));
  const blobs = path.join(tmp, "blobs", "sha256");
  await mkdir(blobs, { recursive: true });

  async function getJson(url, accept) {
    const res = await fetch(url, { headers: { Accept: accept } });
    if (!res.ok) {
      throw new Error(`GET ${url} → HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { buf, json: JSON.parse(buf.toString("utf8")), mediaType: res.headers.get("content-type") };
  }

  async function putBlob(digest, bytes) {
    const hex = digest.replace(/^sha256:/, "");
    const dest = path.join(blobs, hex);
    await writeFile(dest, bytes);
    return bytes.length;
  }

  async function fetchBlob(digest) {
    const hex = digest.replace(/^sha256:/, "");
    const url = `${base}/${registry}/${name}/blobs/sha256:${hex}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`blob ${digest} → HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const sum = createHash("sha256").update(buf).digest("hex");
    if (sum !== hex) throw new Error(`blob digest mismatch for ${digest}`);
    await putBlob(digest, buf);
    return buf.length;
  }

  const listUrl = `${base}/${registry}/${name}/manifests/${ref}`;
  log(`proxy pull ${registry}/${name}:${ref} via ${base}`);
  let { buf: topBuf, json: top } = await getJson(listUrl, ACCEPT_LIST);

  let manifestDigest;
  let manifestBuf;
  let manifestJson;

  const isList =
    top.mediaType?.includes("manifest.list") ||
    top.mediaType?.includes("image.index") ||
    Array.isArray(top.manifests);

  if (isList) {
    const match = (top.manifests || []).find(
      (m) =>
        m.platform?.architecture === platform.architecture &&
        (m.platform?.os || "linux") === platform.os &&
        !m.platform?.variant,
    ) || (top.manifests || []).find(
      (m) =>
        m.platform?.architecture === platform.architecture &&
        (m.platform?.os || "linux") === platform.os,
    );
    if (!match) {
      throw new Error(`no ${platform.os}/${platform.architecture} in ${registry}/${name}:${ref}`);
    }
    manifestDigest = match.digest;
    const manUrl = `${base}/${registry}/${name}/manifests/${manifestDigest}`;
    const man = await getJson(manUrl, ACCEPT_MANIFEST);
    manifestBuf = man.buf;
    manifestJson = man.json;
  } else {
    manifestJson = top;
    manifestBuf = topBuf;
    manifestDigest = `sha256:${createHash("sha256").update(manifestBuf).digest("hex")}`;
  }

  await putBlob(manifestDigest, manifestBuf);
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
      size: manifestBuf.length,
      annotations: {
        "org.opencontainers.image.ref.name": tag,
      },
    })),
  };
  await writeFile(path.join(tmp, "oci-layout"), JSON.stringify({ imageLayoutVersion: "1.0.0" }));
  await writeFile(path.join(tmp, "index.json"), JSON.stringify(index));

  const partial = `${outFile}.partial`;
  await rm(partial, { force: true });
  await execFileAsync("tar", ["-cf", partial, "-C", tmp, "oci-layout", "index.json", "blobs"]);
  await rename(partial, outFile);
  await rm(tmp, { recursive: true, force: true });
  const st = await stat(outFile);
  log(`wrote ${outFile} (${st.size} B) tags=${tags.join(",")}`);
}

async function saveViaDocker(img, outFile) {
  const primary = img.tags[0];
  log(`docker pull --platform linux/arm64 ${primary}`);
  await execFileAsync(
    "docker",
    ["pull", "--platform", "linux/arm64", primary],
    { timeout: 300_000 },
  );
  for (const tag of img.tags.slice(1)) {
    await execFileAsync("docker", ["tag", primary, tag]);
  }
  const partial = `${outFile}.partial`;
  await rm(partial, { force: true });
  await execFileAsync("docker", ["save", "-o", partial, ...img.tags]);
  await rename(partial, outFile);
  const st = await stat(outFile);
  log(`docker save ${outFile} (${st.size} B)`);
}

/**
 * @param {{ imagesDir?: string, proxyBase?: string, preferDocker?: boolean, log?: (m: string) => void }} [opts]
 */
export async function ensurePreloadImages(opts = {}) {
  const dir = opts.imagesDir || IMAGES_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const proxyBase =
    opts.proxyBase ||
    registryProxyBase({
      env: {
        ...process.env,
        // Host tooling talks to wrangler; browser uses Vite same-origin /v2.
        UNKUBE_REGISTRY_PROXY_DIRECT:
          process.env.UNKUBE_REGISTRY_PROXY_DIRECT || "http://127.0.0.1:8787/v2",
      },
    });

  const useDocker = opts.preferDocker !== false && (await dockerAvailable());
  const results = [];

  for (const img of PRELOAD_IMAGES) {
    const outFile = path.join(dir, img.file);
    if (await fileBigEnough(outFile, img.minBytes)) {
      say(`using cached ${img.file}`);
      results.push({ file: outFile, source: "cache" });
      continue;
    }

    let source = "proxy";
    try {
      await pullViaProxyToOciTar({
        registry: img.registry,
        name: img.name,
        ref: img.ref,
        tags: img.tags,
        outFile,
        proxyBase,
      });
    } catch (e) {
      if (!useDocker) throw e;
      say(`proxy pull failed (${e?.message || e}); falling back to docker save`);
      await saveViaDocker(img, outFile);
      source = "docker";
    }
    if (!(await fileBigEnough(outFile, img.minBytes))) {
      throw new Error(`${img.file} too small after pull`);
    }
    results.push({ file: outFile, source });
  }

  await writeFile(
    path.join(dir, "README.md"),
    `# Preloaded OCI/docker image tars (gitignored)

Used by browser CP to \`ctr -n k8s.io images import\` into guest containerd
(IfNotPresent) while Wisp egress is stubbed.

| File | Refs |
| --- | --- |
| \`pause-3.10.tar\` | \`registry.k8s.io/pause:3.10\` |
| \`coredns-1.14.4.tar\` | \`docker.io/coredns/coredns:1.14.4\` |

Regenerate: \`npm run images:ensure\` (needs \`wrangler\` on :8787 or Docker).
Isomorphic registry API: same-origin \`/v2\` (Vite → wrangler locally; CF Worker in prod).
`,
    "utf8",
  );

  return { imagesDir: dir, images: results, proxyBase };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  ensurePreloadImages()
    .then((r) => {
      console.log("OK", r.imagesDir);
      for (const img of r.images) console.log("OK", img.file, img.source);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
