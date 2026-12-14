/**
 * Reusable Node control-plane guest: Alpine + KubeSolo under unkernel.
 *
 * Returns a long-lived handle by default (stay-up). Call stop() to poweroff.
 * Cross-tab LAN / fabric attachment is out of scope until Shape B M4.
 */
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  checkSupport,
  createKernel,
  directBackend,
  fetchDistro,
  nodeFs,
  openDisk,
} from "unkernel";
import { ensureKubeSoloArtifacts, ARTIFACTS_DIR } from "./ensure-artifacts.mjs";
import {
  PREFLIGHT_SCRIPT,
  installScript,
  startScript,
  PROBE_SCRIPT,
  KUBECONFIG_CAPTURE_SCRIPT,
  manifest,
} from "./guest-scripts.mjs";
import { createLifecycle } from "./lifecycle.mjs";

/**
 * @typedef {object} CreateCpGuestOptions
 * @property {number} [cpus]
 * @property {number} [memoryMiB]
 * @property {number} [readyTimeoutMs]
 * @property {boolean} [stayUp] default true
 * @property {string} [artifactsDir]
 * @property {string} [dataDiskPath] optional host file for disposable CP data disk plan
 * @property {boolean} [useTmpfs] default true when no dataDiskPath
 * @property {string} [kubeconfigOut] write captured admin kubeconfig to this host path
 * @property {(msg: string) => void} [log]
 * @property {(bytes: Uint8Array) => void} [onOutput]
 * @property {ReturnType<typeof createLifecycle>} [life]
 */

function defaultLog(msg) {
  console.log(`[cp-guest] ${msg}`);
}

async function guest(vm, script, { timeout = 120_000, onStdout, onStderr } = {}) {
  const r = await vm.exec("sh", ["-c", script], {
    user: "root",
    timeout,
  });
  if (r.stdout) {
    if (onStdout) onStdout(r.stdout);
    else process.stdout.write(r.stdout);
  }
  if (r.stderr) {
    if (onStderr) onStderr(r.stderr);
    else process.stderr.write(r.stderr);
  }
  return r;
}

function parseKubeconfig(stdout) {
  const m = stdout.match(/KUBECONFIG_BEGIN\n([\s\S]*?)\nKUBECONFIG_END/);
  return m ? m[1] : null;
}

/**
 * Boot the CP guest and wait until apiserver /version succeeds.
 * @param {CreateCpGuestOptions} [opts]
 */
export async function createCpGuest(opts = {}) {
  const log = opts.log || defaultLog;
  const cpus = opts.cpus ?? manifest.defaults.cpus;
  const memoryMiB = opts.memoryMiB ?? manifest.defaults.memoryMiB;
  const readyTimeoutMs = opts.readyTimeoutMs ?? manifest.defaults.readyTimeoutMs;
  const stayUp = opts.stayUp !== false;
  const life = opts.life || createLifecycle();

  const t0 = Date.now();
  life.cpBoot();

  const support = await checkSupport();
  if (!support.ok) {
    life.cpFail("unsupported");
    throw new Error(support.problems?.join("\n") || "unkernel unsupported");
  }

  const { artifactsDir } = await ensureKubeSoloArtifacts({
    artifactsDir: opts.artifactsDir || ARTIFACTS_DIR,
    log,
  });

  log("fetching Alpine distro…");
  const distro = await fetchDistro(manifest.unkernel.distro.name);

  /** @type {import('unkernel').BlockDevice[]} */
  const disks = [];
  let useTmpfs = opts.useTmpfs !== false;
  if (opts.dataDiskPath) {
    await mkdir(path.dirname(opts.dataDiskPath), { recursive: true });
    // Empty/missing: create a sparse 1 GiB file for a disposable data disk plan.
    const exists = await access(opts.dataDiskPath).then(() => true).catch(() => false);
    if (!exists) {
      log(`creating disposable data disk ${opts.dataDiskPath} (1 GiB sparse)…`);
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      await promisify(execFile)("truncate", ["-s", "1G", opts.dataDiskPath]);
    }
    disks.push(await openDisk(opts.dataDiskPath, { snapshot: false }));
    useTmpfs = opts.useTmpfs === true; // default off when disk provided
    log("data disk attached (guest must still mkfs/mount — v0 keeps tmpfs unless useTmpfs=false and you mount manually)");
  }

  log(`booting Alpine (cpus=${cpus}, mem=${memoryMiB} MiB, direct net)…`);
  const vm = await createKernel({
    distro,
    cpus,
    memoryMiB,
    // legacy alias used by earlier spikes; memoryMiB is authoritative
    memory: memoryMiB,
    net: directBackend(),
    mounts: {
      "/mnt/host": { fs: nodeFs(artifactsDir), readOnly: true },
    },
    ...(disks.length ? { disks } : {}),
  });

  if (opts.onOutput) {
    vm.onOutput(opts.onOutput);
  } else {
    vm.onOutput((bytes) => process.stdout.write(bytes));
  }

  const markers = [];

  const pre = await guest(vm, PREFLIGHT_SCRIPT);
  if (pre.exitCode !== 0) {
    life.cpFail("preflight");
    await safePoweroff(vm);
    throw new Error("preflight failed: need SMP (≥2 CPUs) with cpuset controller");
  }
  markers.push("PREFLIGHT_OK");

  log("installing KubeSolo into guest…");
  const install = await guest(
    vm,
    installScript({
      hostBinary: "/mnt/host/kubesolo",
      useTmpfs,
      dataTmpfsMiB: manifest.defaults.dataTmpfsMiB,
    }),
    { timeout: 120_000 },
  );
  if (install.exitCode !== 0) {
    life.cpFail("install");
    await safePoweroff(vm);
    throw new Error("KubeSolo install failed");
  }
  markers.push("INSTALL_OK");

  log("starting KubeSolo (embedded apiserver on :6443)…");
  const start = await guest(vm, startScript());
  if (start.exitCode !== 0) {
    life.cpFail("start");
    await safePoweroff(vm);
    throw new Error("failed to start KubeSolo");
  }
  markers.push("START_ISSUED");

  const deadline = Date.now() + readyTimeoutMs;
  let ready = false;
  let versionBody = "";
  while (Date.now() < deadline) {
    const probe = await guest(vm, PROBE_SCRIPT, { timeout: 60_000 });
    if (probe.exitCode === 0) {
      ready = true;
      const bodyLine = (probe.stdout || "").split("\n").find((l) => l.startsWith("BODY:"));
      versionBody = bodyLine ? bodyLine.slice(5) : "";
      markers.push("APISERVER_VERSION_OK");
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  if (!ready) {
    await guest(vm, "echo '--- kubesolo.log ---'; tail -n 80 /var/log/kubesolo.log || true");
    life.cpFail("ready-timeout");
    await safePoweroff(vm);
    throw new Error(`apiserver not ready within ${readyTimeoutMs}ms`);
  }

  life.cpReady();

  const kc = await guest(vm, KUBECONFIG_CAPTURE_SCRIPT);
  const kubeconfig = parseKubeconfig(kc.stdout || "");
  if (kubeconfig && opts.kubeconfigOut) {
    await writeFile(opts.kubeconfigOut, kubeconfig, "utf8");
    log(`wrote host kubeconfig → ${opts.kubeconfigOut}`);
  }

  const elapsedMs = Date.now() - t0;
  log(`CP Ready in ${elapsedMs}ms`);

  if (stayUp) {
    markers.push("CP_STAY_UP_OK");
    console.log("CP_STAY_UP_OK");
  }

  let stopped = false;
  async function stop(reason = "stop") {
    if (stopped) return;
    stopped = true;
    life.cpStop(reason);
    await safePoweroff(vm);
    life.cpAbsent(reason);
  }

  if (!stayUp) {
    await stop("one-shot");
  }

  return {
    vm,
    state: () => life.cp,
    life,
    markers,
    kubeconfigPath: manifest.kubesolo.kubeconfigPath,
    kubeconfig,
    versionBody,
    /** Fabric LAN IP — null until Shape B attaches the CP guest. */
    lanIp: null,
    elapsedMs,
    stayUp,
    stop,
    async probe() {
      const r = await guest(vm, PROBE_SCRIPT, { timeout: 60_000 });
      return r.exitCode === 0;
    },
    async captureKubeconfig() {
      const r = await guest(vm, KUBECONFIG_CAPTURE_SCRIPT);
      return parseKubeconfig(r.stdout || "");
    },
  };
}

async function safePoweroff(vm) {
  try {
    await vm.exec("sh", ["-c", "poweroff || true"], { user: "root", timeout: 30_000 });
  } catch {
    /* ignore */
  }
  try {
    await vm.exited;
  } catch {
    /* ignore */
  }
}

export { manifest, ARTIFACTS_DIR, createLifecycle };
