/**
 * Initial API server from unkernel: Alpine + Portainer KubeSolo (musl arm64).
 *
 * Why not Talos / linuxkit / Flatcar / Bottlerocket as the guest OS?
 * Those ship their own kernel + init. unkernel *is* the kernel (WASM); we
 * only swap userspace. Full immutable K8s OS images therefore do not boot
 * here. KubeSolo is a tiny single-binary embedded control plane (apiserver
 * on :6443) that runs on Alpine’s userspace under unkernel — closest fit.
 *
 * Proof is guest-local (curl :6443). Fake-TCP / LAN fabric is out of scope.
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import {
  checkSupport,
  createKernel,
  directBackend,
  fetchDistro,
  nodeFs,
} from "unkernel";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARTIFACTS = path.join(__dirname, "artifacts");

const KUBESOLO_VER = "v1.3.2";
const KUBESOLO_ASSET = `kubesolo-${KUBESOLO_VER}-linux-arm64-musl.tar.gz`;
const KUBESOLO_URL = `https://github.com/portainer/kubesolo/releases/download/${KUBESOLO_VER}/${KUBESOLO_ASSET}`;
const KUBESOLO_SHA256 =
  "6cb413ae5631f0c2cccc6c4ea36c627a5e5050415eb5c0fb92ef500a6cc9fb0e";

const READY_TIMEOUT_MS = Number(process.env.APISERVER_READY_MS || 10 * 60 * 1000);
const MEMORY_MIB = Number(process.env.APISERVER_MEM || 1536);

function log(msg) {
  console.log(`[apiserver] ${msg}`);
}

async function sha256File(file) {
  const h = createHash("sha256");
  h.update(await readFile(file));
  return h.digest("hex");
}

async function ensureKubeSolo() {
  await mkdir(ARTIFACTS, { recursive: true });
  const archive = path.join(ARTIFACTS, KUBESOLO_ASSET);
  const binary = path.join(ARTIFACTS, "kubesolo");

  const archiveOk =
    (await access(archive).then(() => true).catch(() => false)) &&
    (await sha256File(archive)) === KUBESOLO_SHA256;

  if (!archiveOk) {
    log(`downloading ${KUBESOLO_ASSET} (~74 MiB)…`);
    const partial = `${archive}.partial`;
    const res = await fetch(KUBESOLO_URL);
    if (!res.ok || !res.body) {
      throw new Error(`download failed: HTTP ${res.status}`);
    }
    await pipeline(res.body, createWriteStream(partial));
    const sum = await sha256File(partial);
    if (sum !== KUBESOLO_SHA256) {
      throw new Error(`sha256 mismatch: got ${sum}`);
    }
    await rename(partial, archive);
  } else {
    log(`using cached ${KUBESOLO_ASSET}`);
  }

  const needExtract =
    !(await access(binary).then(() => true).catch(() => false));
  if (needExtract) {
    log("extracting kubesolo binary…");
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    await promisify(execFile)("tar", ["-xzf", archive, "-C", ARTIFACTS]);
  }

  // Keep a tiny README next to the binary for humans poking the dir.
  await writeFile(
    path.join(ARTIFACTS, "README.md"),
    `# Spike artifacts (gitignored binaries)

- \`${KUBESOLO_ASSET}\` — Portainer KubeSolo ${KUBESOLO_VER} musl arm64
- \`kubesolo\` — extracted binary (static)

Pinned SHA-256: \`${KUBESOLO_SHA256}\`
`,
    "utf8",
  );

  return binary;
}

async function guest(vm, script, { timeout = 120_000 } = {}) {
  const r = await vm.exec("sh", ["-c", script], {
    user: "root",
    timeout,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  return r;
}

async function main() {
  const t0 = Date.now();
  const support = await checkSupport();
  if (!support.ok) {
    console.error(support.problems?.join("\n") || support);
    process.exit(1);
  }

  await ensureKubeSolo();

  log("fetching Alpine distro…");
  const distro = await fetchDistro("alpine");
  log(`booting Alpine (cpus=2, mem=${MEMORY_MIB} MiB, direct net)…`);

  const vm = await createKernel({
    distro,
    cpus: 2,
    memory: MEMORY_MIB,
    net: directBackend(),
    mounts: {
      "/mnt/host": { fs: nodeFs(ARTIFACTS), readOnly: true },
    },
  });

  vm.onOutput((bytes) => process.stdout.write(bytes));

  // Preflight: SMP + cpuset (k8s needs them).
  const pre = await guest(
    vm,
    `set -e
nproc
cat /sys/fs/cgroup/cgroup.controllers
grep -qw cpuset /sys/fs/cgroup/cgroup.controllers
test "$(nproc)" -ge 2
echo PREFLIGHT_OK`,
  );
  if (pre.exitCode !== 0) {
    throw new Error("preflight failed: need SMP (≥2 CPUs) with cpuset controller");
  }

  log("installing KubeSolo into guest…");
  // Binary is ~176 MiB; copy off the 9p mount into a tmpfs/data path.
  const install = await guest(
    vm,
    `set -e
mkdir -p /var/lib/kubesolo /usr/local/bin /etc/kubesolo /var/log
# Prefer a tmpfs data dir: root overlay + containerd layers fight otherwise.
mount -t tmpfs -o size=512m kw-kubesolo /var/lib/kubesolo || true
# Run from 9p mount (176 MiB static binary — avoid copying into overlay RAM).
test -x /mnt/host/kubesolo
hostname unkube-cp
cat >/etc/kubesolo/config.yaml <<'EOF'
apiVersion: kubesolo.io/v1alpha1
kind: Config
path: /var/lib/kubesolo
kubernetes:
  nodeName: unkube-cp
  apiServer:
    port: 6443
    startupTimeoutSeconds: 600
network:
  loadBalancer:
    enabled: false
storage:
  localPath:
    enabled: false
logging:
  debug: true
EOF
/mnt/host/kubesolo --version
echo INSTALL_OK`,
    { timeout: 120_000 },
  );
  if (install.exitCode !== 0) {
    throw new Error("KubeSolo install failed");
  }

  log("starting KubeSolo (embedded apiserver on :6443)…");
  // BusyBox setsid has no -f; background with & + disown-equivalent.
  const start = await guest(
    vm,
    `set -e
rm -f /var/log/kubesolo.log
# Run via a copied path name so pgrep is unambiguous.
ln -sf /mnt/host/kubesolo /usr/local/bin/kubesolo
setsid sh -c 'exec /usr/local/bin/kubesolo --config=/etc/kubesolo/config.yaml >>/var/log/kubesolo.log 2>&1 </dev/null' &
sleep 3
ps aux | head -20 || true
pgrep -l -f '/usr/local/bin/kubesolo --config' || true
wc -c /var/log/kubesolo.log; head -n 40 /var/log/kubesolo.log || true
echo START_ISSUED`,
  );
  if (start.exitCode !== 0) {
    throw new Error("failed to start KubeSolo");
  };

  const deadline = Date.now() + READY_TIMEOUT_MS;
  let ready = false;
  while (Date.now() < deadline) {
    const probe = await guest(
      vm,
      `set +e
# Process up? Match the real argv, not this probe script.
pgrep -f '/usr/local/bin/kubesolo --config' >/dev/null
PROC=$?
# Listen on 6443?
(ss -lnt 2>/dev/null || netstat -lnt 2>/dev/null || true) | grep -E '[:.]6443' >/tmp/listen.txt
# HTTPS /version (insecure: self-signed bootstrap certs)
BODY=$(curl -ksS -m 5 https://127.0.0.1:6443/version 2>/tmp/curl.err)
CURL=$?
echo "proc=$PROC curl=$CURL"
echo "LISTEN:$(tr '\\n' ' ' </tmp/listen.txt 2>/dev/null)"
echo "BODY:$BODY"
echo "CURLERR:$(tr '\\n' ' ' </tmp/curl.err 2>/dev/null)"
tail -n 12 /var/log/kubesolo.log 2>/dev/null || true
if [ "$CURL" -eq 0 ] && echo "$BODY" | grep -q '"major"'; then
  echo APISERVER_VERSION_OK
  exit 0
fi
PONG=$(curl -ksS -m 3 https://127.0.0.1:6443/ping 2>/dev/null)
if [ "$PONG" = pong ]; then
  echo APISERVER_PING_OK
  exit 0
fi
exit 1`,
      { timeout: 60_000 },
    );
    if (probe.exitCode === 0) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  if (!ready) {
    await guest(vm, "echo '--- kubesolo.log ---'; tail -n 80 /var/log/kubesolo.log || true");
    throw new Error(`apiserver not ready within ${READY_TIMEOUT_MS}ms`);
  }

  // Extra: dump kubeconfig path if present (for later kubectl from host via vsock).
  await guest(
    vm,
    `set +e
ls -la /var/lib/kubesolo 2>/dev/null | head
find /var/lib/kubesolo /etc/kubesolo -name '*.kubeconfig' -o -name 'admin*.conf' -o -name 'kubeconfig' 2>/dev/null | head
echo APISERVER_SPIKE_OK total_ms=$(( $(date +%s%3N 2>/dev/null || echo 0) ))`,
  );

  log(`success in ${Date.now() - t0}ms — powering off`);
  await guest(vm, "poweroff || true").catch(() => {});
  const ex = await vm.exited;
  log(`exited kind=${ex.kind} code=${ex.code}`);
  process.exit(0);
}

main().catch(async (err) => {
  console.error("[apiserver] FAILED:", err);
  process.exit(1);
});
