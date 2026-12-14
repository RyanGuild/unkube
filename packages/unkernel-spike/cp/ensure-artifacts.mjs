/**
 * Download + verify the pinned KubeSolo archive and extract the binary.
 * Used by createCpGuest (Node) and `npm run artifacts:ensure`.
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import manifest from "./manifest.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ARTIFACTS_DIR = path.join(__dirname, "..", "artifacts");

const { kubesolo } = manifest;

function log(msg) {
  console.log(`[cp-artifacts] ${msg}`);
}

async function sha256File(file) {
  const h = createHash("sha256");
  h.update(await readFile(file));
  return h.digest("hex");
}

/**
 * @param {{ artifactsDir?: string, log?: (msg: string) => void }} [opts]
 * @returns {Promise<{ archive: string, binary: string, artifactsDir: string }>}
 */
export async function ensureKubeSoloArtifacts(opts = {}) {
  const dir = opts.artifactsDir || ARTIFACTS_DIR;
  const say = opts.log || log;
  await mkdir(dir, { recursive: true });

  const archive = path.join(dir, kubesolo.asset);
  const binary = path.join(dir, kubesolo.binaryName);

  const archiveOk =
    (await access(archive).then(() => true).catch(() => false)) &&
    (await sha256File(archive)) === kubesolo.sha256;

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

  await writeFile(
    path.join(dir, "README.md"),
    `# Spike artifacts (gitignored binaries)

- \`${kubesolo.asset}\` — Portainer KubeSolo ${kubesolo.version} musl arm64
- \`${kubesolo.binaryName}\` — extracted binary (static)

Pinned SHA-256: \`${kubesolo.sha256}\`

Run \`npm run artifacts:ensure\` before browser CP boot (serves via Vite \`/artifacts/\`).
`,
    "utf8",
  );

  return { archive, binary, artifactsDir: dir };
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  ensureKubeSoloArtifacts()
    .then((r) => {
      console.log("OK", r.binary);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
