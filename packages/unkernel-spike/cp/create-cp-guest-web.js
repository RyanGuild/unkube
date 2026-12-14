/**
 * Browser control-plane guest: Alpine + KubeSolo under unkernel/web.
 *
 * Requires:
 * - Chrome/Edge 137+ (JSPI) + COOP/COEP (Vite headers)
 * - `npm run artifacts:ensure` so `/artifacts/kubesolo` and
 *   `/artifacts/alpine.erofs` are served same-origin (GitHub release assets
 *   lack CORP/ACAO and fail under COEP require-corp)
 *
 * Net stays directBackend stub / default until Shape B fabric tunnel exists.
 * Proof is guest-local curl via vm.exec (not cross-tab).
 */
import {
  checkSupport,
  createKernel,
  MemoryFs,
} from "unkernel/web";
import {
  PREFLIGHT_SCRIPT,
  installScript,
  startScript,
  PROBE_SCRIPT,
  KUBECONFIG_CAPTURE_SCRIPT,
  manifest,
} from "./guest-scripts.mjs";
import { createLifecycle } from "./lifecycle.mjs";

function defaultLog(msg) {
  console.log(`[cp-guest-web] ${msg}`);
}

async function guest(vm, script, { timeout = 120_000 } = {}) {
  return vm.exec("sh", ["-c", script], { user: "root", timeout });
}

function parseKubeconfig(stdout) {
  const m = String(stdout || "").match(/KUBECONFIG_BEGIN\n([\s\S]*?)\nKUBECONFIG_END/);
  return m ? m[1] : null;
}

/**
 * Fetch the extracted kubesolo binary from the Vite/static artifacts path.
 * @param {string} [url]
 */
export async function loadKubeSoloBinary(url = "/artifacts/kubesolo") {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `failed to fetch ${url}: HTTP ${res.status}. Run npm run artifacts:ensure first.`,
    );
  }
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * @param {object} [opts]
 * @param {number} [opts.cpus]
 * @param {number} [opts.memoryMiB]
 * @param {number} [opts.readyTimeoutMs]
 * @param {(msg: string) => void} [opts.log]
 * @param {(bytes: Uint8Array) => void} [opts.onOutput]
 * @param {string} [opts.distroUrl]
 * @param {string} [opts.kubesoloUrl]
 * @param {ReturnType<typeof createLifecycle>} [opts.life]
 */
export async function createCpGuestWeb(opts = {}) {
  const log = opts.log || defaultLog;
  const cpus = opts.cpus ?? manifest.defaults.cpus;
  const memoryMiB = opts.memoryMiB ?? manifest.defaults.memoryMiB;
  const readyTimeoutMs = opts.readyTimeoutMs ?? manifest.defaults.readyTimeoutMs;
  const life = opts.life || createLifecycle();
  const t0 = performance.now();

  life.cpBoot();

  const support = await checkSupport();
  if (!support.ok) {
    life.cpFail("unsupported");
    throw new Error(support.problems?.join("; ") || "unkernel unsupported");
  }

  log("loading KubeSolo binary…");
  const binary = await loadKubeSoloBinary(opts.kubesoloUrl);
  const hostFs = new MemoryFs();
  hostFs.writeFile("/kubesolo", binary, { mode: 0o755 });

  // Same-origin default: COEP blocks cross-origin GitHub release fetches.
  const distroUrl = opts.distroUrl || `/artifacts/${manifest.unkernel.distro.file}`;

  log(`booting Alpine from ${distroUrl} (cpus=${cpus}, mem=${memoryMiB} MiB)…`);
  // cpus>1 needs worker mode on the browser main thread (atomic.wait32).
  const vm = await createKernel({
    worker: true,
    distro: distroUrl,
    cpus,
    memoryMiB,
    mounts: {
      "/mnt/host": { fs: hostFs, readOnly: true },
    },
  });

  if (opts.onOutput) {
    vm.onOutput(opts.onOutput);
  }

  const markers = [];

  const pre = await guest(vm, PREFLIGHT_SCRIPT);
  if (pre.exitCode !== 0) {
    life.cpFail("preflight");
    await safePoweroff(vm);
    throw new Error("preflight failed");
  }
  markers.push("PREFLIGHT_OK");
  log("PREFLIGHT_OK");

  const install = await guest(
    vm,
    installScript({ hostBinary: "/mnt/host/kubesolo", useTmpfs: true }),
    { timeout: 120_000 },
  );
  if (install.exitCode !== 0) {
    life.cpFail("install");
    await safePoweroff(vm);
    throw new Error("KubeSolo install failed");
  }
  markers.push("INSTALL_OK");
  log("INSTALL_OK");

  const start = await guest(vm, startScript({ hostBinary: "/mnt/host/kubesolo" }));
  if (start.exitCode !== 0) {
    life.cpFail("start");
    await safePoweroff(vm);
    throw new Error("failed to start KubeSolo");
  }
  markers.push("START_ISSUED");
  log("START_ISSUED");

  const deadline = performance.now() + readyTimeoutMs;
  let ready = false;
  let versionBody = "";
  while (performance.now() < deadline) {
    const probe = await guest(vm, PROBE_SCRIPT, { timeout: 60_000 });
    if (probe.exitCode === 0) {
      ready = true;
      const bodyLine = String(probe.stdout || "")
        .split("\n")
        .find((l) => l.startsWith("BODY:"));
      versionBody = bodyLine ? bodyLine.slice(5) : "";
      markers.push("APISERVER_VERSION_OK");
      log("APISERVER_VERSION_OK");
      break;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }

  if (!ready) {
    life.cpFail("ready-timeout");
    await safePoweroff(vm);
    throw new Error(`apiserver not ready within ${readyTimeoutMs}ms`);
  }

  life.cpReady();
  markers.push("CP_BROWSER_BOOT_OK");
  log("CP_BROWSER_BOOT_OK");

  const kc = await guest(vm, KUBECONFIG_CAPTURE_SCRIPT);
  const kubeconfig = parseKubeconfig(kc.stdout);

  let stopped = false;
  async function stop(reason = "stop") {
    if (stopped) return;
    stopped = true;
    life.cpStop(reason);
    await safePoweroff(vm);
    life.cpAbsent(reason);
  }

  return {
    vm,
    state: () => life.cp,
    life,
    markers,
    kubeconfigPath: manifest.kubesolo.kubeconfigPath,
    kubeconfig,
    versionBody,
    lanIp: null,
    elapsedMs: Math.round(performance.now() - t0),
    stop,
    async probe() {
      const r = await guest(vm, PROBE_SCRIPT, { timeout: 60_000 });
      return r.exitCode === 0;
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

export { manifest, createLifecycle };
