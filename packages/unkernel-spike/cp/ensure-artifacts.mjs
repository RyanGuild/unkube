/**
 * Download + verify pinned CP artifacts for Node and browser boots.
 * Used by createCpGuest (Node) and `npm run artifacts:ensure`.
 *
 * Browser CP needs alpine.erofs same-origin: Vite serves COEP require-corp,
 * and GitHub release assets have neither ACAO nor CORP, so cross-origin
 * fetch of the distro URL fails with BootError "Failed to fetch".
 */
import { createHash } from "node:crypto";
import { createWriteStream, constants as fsConstants } from "node:fs";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  rename,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import manifest from "./manifest.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ARTIFACTS_DIR = path.join(__dirname, "..", "artifacts");

const { kubesolo, unkernel, curl: curlPin, ctr: ctrPin } = manifest;
const DISTRO_FILE = unkernel.distro.file;
const DISTRO_URL = `${unkernel.releaseUrl}${DISTRO_FILE}`;
const DISTRO_SHA256 = unkernel.distro.sha256;

function log(msg) {
  console.log(`[cp-artifacts] ${msg}`);
}

async function sha256File(file) {
  const h = createHash("sha256");
  h.update(await readFile(file));
  return h.digest("hex");
}

async function fileMatchesSha(file, expected) {
  try {
    await access(file, fsConstants.R_OK);
  } catch {
    return false;
  }
  return (await sha256File(file)) === expected;
}

/**
 * Prefer unkernel's Node cache (~/.cache/unkernel/v<ver>/alpine.erofs) when present.
 */
function unkernelCacheDistroCandidates() {
  const ver = unkernel.package;
  const base = path.join(os.homedir(), ".cache", "unkernel");
  return [
    path.join(base, `v${ver}`, DISTRO_FILE),
    path.join(base, ver, DISTRO_FILE),
  ];
}

/**
 * Ensure alpine.erofs is in artifacts/ (same-origin for Vite / COEP).
 * @param {{ artifactsDir?: string, log?: (msg: string) => void }} [opts]
 * @returns {Promise<{ distro: string, artifactsDir: string }>}
 */
export async function ensureAlpineDistro(opts = {}) {
  const dir = opts.artifactsDir || ARTIFACTS_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const distro = path.join(dir, DISTRO_FILE);
  if (await fileMatchesSha(distro, DISTRO_SHA256)) {
    say(`using cached ${DISTRO_FILE}`);
    return { distro, artifactsDir: dir };
  }

  for (const cachePath of unkernelCacheDistroCandidates()) {
    if (await fileMatchesSha(cachePath, DISTRO_SHA256)) {
      say(`copying ${DISTRO_FILE} from unkernel cache…`);
      await copyFile(cachePath, distro);
      return { distro, artifactsDir: dir };
    }
  }

  say(`downloading ${DISTRO_FILE} (~${Math.round(unkernel.distro.size / 1e6)} MiB)…`);
  const partial = `${distro}.partial`;
  const res = await fetch(DISTRO_URL);
  if (!res.ok || !res.body) {
    throw new Error(`distro download failed: HTTP ${res.status} from ${DISTRO_URL}`);
  }
  await pipeline(res.body, createWriteStream(partial));
  const sum = await sha256File(partial);
  if (sum !== DISTRO_SHA256) {
    throw new Error(`distro sha256 mismatch: got ${sum}`);
  }
  await rename(partial, distro);
  say(`cached ${DISTRO_FILE}`);
  return { distro, artifactsDir: dir };
}

/**
 * @param {{ artifactsDir?: string, log?: (msg: string) => void }} [opts]
 * @returns {Promise<{ archive: string, binary: string, distro: string, artifactsDir: string }>}
 */
export async function ensureKubeSoloArtifacts(opts = {}) {
  const dir = opts.artifactsDir || ARTIFACTS_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const { distro } = await ensureAlpineDistro({ artifactsDir: dir, log: say });

  const archive = path.join(dir, kubesolo.asset);
  const binary = path.join(dir, kubesolo.binaryName);

  const archiveOk = await fileMatchesSha(archive, kubesolo.sha256);

  if (!archiveOk) {
    say(`downloading ${kubesolo.asset} (~74 MiB)…`);
    const partial = `${archive}.partial`;
    const res = await fetch(kubesolo.url);
    if (!res.ok || !res.body) {
      throw new Error(`download failed: HTTP ${res.status}`);
    }
    await pipeline(res.body, createWriteStream(partial));
    const sum = await sha256File(partial);
    if (sum !== kubesolo.sha256) {
      throw new Error(`sha256 mismatch: got ${sum}`);
    }
    await rename(partial, archive);
  } else {
    say(`using cached ${kubesolo.asset}`);
  }

  const needExtract = !(await access(binary).then(() => true).catch(() => false));
  if (needExtract) {
    say("extracting kubesolo binary…");
    await promisify(execFile)("tar", ["-xzf", archive, "-C", dir]);
  }

  const curlBinary = await ensureStaticCurl({ artifactsDir: dir, log: say });
  const ctrBinary = await ensureStaticCtr({ artifactsDir: dir, log: say });

  await writeFile(
    path.join(dir, "README.md"),
    `# Spike artifacts (gitignored binaries)

- \`${DISTRO_FILE}\` — unkernel Alpine distro (${unkernel.package}), SHA-256 \`${DISTRO_SHA256}\`
- \`${kubesolo.asset}\` — Portainer KubeSolo ${kubesolo.version} musl arm64
- \`${kubesolo.binaryName}\` — extracted binary (static)
- \`${curlPin.binaryName}\` — static aarch64 musl curl ${curlPin.version} (apiserver mTLS probes)
- \`${ctrPin.binaryName}\` — static aarch64 ctr ${ctrPin.version} (image preload import)

KubeSolo archive SHA-256: \`${kubesolo.sha256}\`
curl binary SHA-256: \`${curlPin.sha256}\`
ctr binary SHA-256: \`${ctrPin.binarySha256}\`

Run \`npm run artifacts:ensure\` before browser CP boot (serves via Vite \`/artifacts/\`).
Alpine must be same-origin: COEP \`require-corp\` blocks GitHub release fetches (no CORP/ACAO).
Also run \`npm run images:ensure\` for pause/coredns/nginx preload tars.
`,
    "utf8",
  );

  return {
    archive,
    binary,
    distro,
    curl: curlBinary,
    ctr: ctrBinary,
    artifactsDir: dir,
  };
}

/**
 * Static aarch64 musl curl for guest API probes (distro has no real curl/openssl).
 * @param {{ artifactsDir?: string, log?: (msg: string) => void }} [opts]
 */
export async function ensureStaticCurl(opts = {}) {
  const dir = opts.artifactsDir || ARTIFACTS_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const binary = path.join(dir, curlPin.binaryName);
  if (await fileMatchesSha(binary, curlPin.sha256)) {
    say(`using cached ${curlPin.binaryName}`);
    return binary;
  }

  const archive = path.join(dir, curlPin.asset);
  say(`downloading ${curlPin.asset}…`);
  const partial = `${archive}.partial`;
  const res = await fetch(curlPin.url);
  if (!res.ok || !res.body) {
    throw new Error(`curl download failed: HTTP ${res.status}`);
  }
  await pipeline(res.body, createWriteStream(partial));
  await rename(partial, archive);

  const extractDir = path.join(dir, ".curl-extract");
  await mkdir(extractDir, { recursive: true });
  await promisify(execFile)("tar", ["-xJf", archive, "-C", extractDir]);
  const extracted = path.join(extractDir, "curl");
  await access(extracted, fsConstants.R_OK);
  await copyFile(extracted, binary);
  await promisify(execFile)("chmod", ["755", binary]);
  const sum = await sha256File(binary);
  if (sum !== curlPin.sha256) {
    throw new Error(`curl sha256 mismatch: got ${sum}`);
  }
  say(`cached ${curlPin.binaryName}`);
  return binary;
}

/**
 * Static aarch64 ctr for guest image import into KubeSolo containerd.
 * @param {{ artifactsDir?: string, log?: (msg: string) => void }} [opts]
 */
export async function ensureStaticCtr(opts = {}) {
  const dir = opts.artifactsDir || ARTIFACTS_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const binary = path.join(dir, ctrPin.binaryName);
  if (await fileMatchesSha(binary, ctrPin.binarySha256)) {
    say(`using cached ${ctrPin.binaryName}`);
    return binary;
  }

  const archive = path.join(dir, ctrPin.asset);
  if (!(await fileMatchesSha(archive, ctrPin.sha256))) {
    say(`downloading ${ctrPin.asset}…`);
    const partial = `${archive}.partial`;
    const res = await fetch(ctrPin.url);
    if (!res.ok || !res.body) {
      throw new Error(`ctr download failed: HTTP ${res.status}`);
    }
    await pipeline(res.body, createWriteStream(partial));
    const sum = await sha256File(partial);
    if (sum !== ctrPin.sha256) {
      throw new Error(`ctr archive sha256 mismatch: got ${sum}`);
    }
    await rename(partial, archive);
  } else {
    say(`using cached ${ctrPin.asset}`);
  }

  const extractDir = path.join(dir, ".ctr-extract");
  await mkdir(extractDir, { recursive: true });
  await promisify(execFile)("tar", ["-xzf", archive, "-C", extractDir]);
  const extracted = path.join(extractDir, "bin", "ctr");
  await access(extracted, fsConstants.R_OK);
  await copyFile(extracted, binary);
  await promisify(execFile)("chmod", ["755", binary]);
  const sum = await sha256File(binary);
  if (sum !== ctrPin.binarySha256) {
    throw new Error(`ctr binary sha256 mismatch: got ${sum}`);
  }
  say(`cached ${ctrPin.binaryName}`);
  return binary;
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  ensureKubeSoloArtifacts()
    .then((r) => {
      console.log("OK", r.binary);
      console.log("OK", r.distro);
      console.log("OK", r.curl);
      console.log("OK", r.ctr);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
