/**
 * Browser control-plane guest: Alpine + KubeSolo under unkernel/web.
 *
 * Requires:
 * - Chrome/Edge 137+ (JSPI) + COOP/COEP (Vite headers)
 * - `npm run artifacts:ensure` so `/artifacts/kubesolo` and
 *   `/artifacts/alpine.erofs` are served same-origin (GitHub release assets
 *   lack CORP/ACAO and fail under COEP require-corp)
 *
 * Host network: Shape B fabric NetTunnel (SharedWorker demux) + stub Wisp
 * egress so kwnet has eth0. LAN is 10.250.0.0/16 via the tunnel.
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
import { attachFabricNet } from "./attach-fabric-net.js";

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
 * @param {boolean} [opts.fabric] default true — attach Shape B host net
 * @param {ReturnType<typeof createLifecycle>} [opts.life]
 */
export async function createCpGuestWeb(opts = {}) {
  const log = opts.log || defaultLog;
  const cpus = opts.cpus ?? manifest.defaults.cpus;
  const memoryMiB = opts.memoryMiB ?? manifest.defaults.memoryMiB;
  const readyTimeoutMs = opts.readyTimeoutMs ?? manifest.defaults.readyTimeoutMs;
  const life = opts.life || createLifecycle();
  const useFabric = opts.fabric !== false;
  const t0 = performance.now();

  life.cpBoot();

  const support = await checkSupport();
  if (!support.ok) {
    life.cpFail("unsupported");
    throw new Error(support.problems?.join("; ") || "unkernel unsupported");
  }

  /** @type {Awaited<ReturnType<typeof attachFabricNet>> | null} */
  let fabric = null;
  if (useFabric) {
    try {
      fabric = await attachFabricNet({ log });
    } catch (e) {
      life.cpFail("fabric");
      throw new Error(`fabric attach failed: ${e?.message || e}`, { cause: e });
    }
  } else {
    log("fabric disabled — guest will have no host network (kwnet: no host network)");
  }

  log("loading KubeSolo binary…");
  const binary = await loadKubeSoloBinary(opts.kubesoloUrl);
  const hostFs = new MemoryFs();
  hostFs.writeFile("/kubesolo", binary, { mode: 0o755 });

  // Same-origin default: COEP blocks cross-origin GitHub release fetches.
  const distroUrl = opts.distroUrl || `/artifacts/${manifest.unkernel.distro.file}`;

  log(`booting Alpine from ${distroUrl} (cpus=${cpus}, mem=${memoryMiB} MiB)…`);
  // cpus>1 needs worker mode on the browser main thread (atomic.wait32).
  let vm;
  try {
    vm = await createKernel({
      worker: true,
      distro: distroUrl,
      cpus,
      memoryMiB,
      mounts: {
        "/mnt/host": { fs: hostFs, readOnly: true },
      },
      ...(fabric ? fabric.kernelNet : {}),
    });
  } catch (e) {
    fabric?.close();
    life.cpFail("boot");
    throw e;
  }

  if (opts.onOutput) {
    vm.onOutput(opts.onOutput);
  }

  const markers = [];
  if (fabric) {
    markers.push("FABRIC_CP_ATTACHED");
    log(`FABRIC_CP_ATTACHED lanIp=${fabric.lanIp}`);
  }

  const pre = await guest(vm, PREFLIGHT_SCRIPT);
  if (pre.exitCode !== 0) {
    life.cpFail("preflight");
    await safePoweroff(vm);
    fabric?.close();
    throw new Error("preflight failed");
  }
  markers.push("PREFLIGHT_OK");
  log("PREFLIGHT_OK");

  // Confirm kwnet has a host network (eth0 / inet) after fabric attach.
  const netCheck = await guest(
    vm,
    `set +e
ip link show 2>/dev/null || ifconfig -a 2>/dev/null || true
ip -4 addr show 2>/dev/null || true
dmesg 2>/dev/null | grep -i kwnet | tail -n 20 || true
echo NETCHECK_DONE
`,
    { timeout: 30_000 },
  );
  const netOut = String(netCheck.stdout || "");
  if (/kwnet: no host network/.test(netOut)) {
    log("WARN: still seeing kwnet: no host network in dmesg");
  } else if (/kwnet host network/i.test(netOut) || /eth0/.test(netOut)) {
    markers.push("HOST_NET_OK");
    log("HOST_NET_OK");
  } else {
    log(`netcheck:\n${netOut.slice(0, 800)}`);
  }

  const install = await guest(
    vm,
    installScript({ hostBinary: "/mnt/host/kubesolo", useTmpfs: true }),
    { timeout: 120_000 },
  );
  if (install.exitCode !== 0) {
    life.cpFail("install");
    await safePoweroff(vm);
    fabric?.close();
    throw new Error("KubeSolo install failed");
  }
  markers.push("INSTALL_OK");
  log("INSTALL_OK");

  const start = await guest(vm, startScript({ hostBinary: "/mnt/host/kubesolo" }));
  if (start.exitCode !== 0) {
    life.cpFail("start");
    await safePoweroff(vm);
    fabric?.close();
    throw new Error("failed to start KubeSolo");
  }
  markers.push("START_ISSUED");
  log("START_ISSUED");

  const deadline = performance.now() + readyTimeoutMs;
  let ready = false;
  let versionBody = "";
  let probeAttempt = 0;
  while (performance.now() < deadline) {
    probeAttempt++;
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
    const snippet = String(probe.stdout || "")
      .split("\n")
      .filter((l) => /^(proc=|LISTEN:|BODY:|CURLERR:|APISERVER_)/.test(l) || /error|fail/i.test(l))
      .slice(0, 8)
      .join(" | ");
    log(`probe#${probeAttempt} not ready yet${snippet ? `: ${snippet}` : ""}`);
    await new Promise((r) => setTimeout(r, 5000));
  }

  if (!ready) {
    life.cpFail("ready-timeout");
    await safePoweroff(vm);
    fabric?.close();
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
    fabric?.close();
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
    lanIp: fabric?.lanIp ?? null,
    fabricPath: fabric?.path ?? null,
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
