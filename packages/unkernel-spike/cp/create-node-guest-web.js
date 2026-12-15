/**
 * Browser compute-node guest: Alpine under unkernel/web Dedicated Worker.
 *
 * Play/Stop for SPA ClusterSession. Not a Kubernetes join yet (KubeSolo is
 * single-node; interim Ready = fabric + host net). Distinct fabric tabId/LAN IP
 * from CP so multi-kernel from one document is proven.
 */
import { checkSupport, createKernel } from "unkernel/web";
import { createLifecycle, NodeState } from "./lifecycle.mjs";
import { attachFabricNet } from "./attach-fabric-net.js";
import { manifest } from "./guest-scripts.mjs";

function defaultLog(msg) {
  console.log(`[node-guest-web] ${msg}`);
}

async function guest(vm, script, { timeout = 60_000 } = {}) {
  return vm.exec("sh", ["-c", script], { user: "root", timeout });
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

/**
 * @param {object} opts
 * @param {string} opts.name node name (e.g. worker-1)
 * @param {number} [opts.cpus]
 * @param {number} [opts.memoryMiB]
 * @param {(msg: string) => void} [opts.log]
 * @param {(bytes: Uint8Array) => void} [opts.onOutput]
 * @param {string} [opts.distroUrl]
 * @param {boolean} [opts.fabric] default true
 * @param {ReturnType<typeof createLifecycle>} [opts.life]
 * @param {string} [opts.tabId] fabric client id
 */
export async function createNodeGuestWeb(opts = {}) {
  const name = opts.name || "worker-1";
  const log = opts.log || defaultLog;
  const cpus = opts.cpus ?? 2;
  const memoryMiB = opts.memoryMiB ?? 512;
  const life = opts.life || createLifecycle();
  const useFabric = opts.fabric !== false;
  const t0 = performance.now();
  const markers = [];

  // nodePlay already Booting when called from session; tolerate Absent→Booting.
  const cur = life.nodes[name] || NodeState.Absent;
  if (cur === NodeState.Absent) {
    life.nodePlay(name, { requireCp: opts.requireCp !== false, queue: opts.queue });
  } else if (cur !== NodeState.Booting) {
    life.nodeBooting(name);
  }

  const support = await checkSupport();
  if (!support.ok) {
    life.nodeAbsent(name, "unsupported");
    throw new Error(support.problems?.join("; ") || "unkernel unsupported");
  }

  /** @type {Awaited<ReturnType<typeof attachFabricNet>> | null} */
  let fabric = null;
  if (useFabric) {
    try {
      fabric = await attachFabricNet({
        log,
        tabId: opts.tabId || `node-${name}-${crypto.randomUUID()}`,
      });
    } catch (e) {
      life.nodeAbsent(name, "fabric");
      throw new Error(`fabric attach failed: ${e?.message || e}`, { cause: e });
    }
  } else {
    log("fabric disabled — node guest will have no host network");
  }

  const distroUrl =
    opts.distroUrl || `/artifacts/${manifest.unkernel.distro.file}`;

  log(
    `booting node ${name} from ${distroUrl} (cpus=${cpus}, mem=${memoryMiB} MiB)…`,
  );

  let vm;
  try {
    vm = await createKernel({
      worker: true,
      distro: distroUrl,
      cpus,
      memoryMiB,
      ...(fabric ? fabric.kernelNet : {}),
    });
  } catch (e) {
    fabric?.close();
    life.nodeAbsent(name, "boot");
    throw e;
  }

  if (opts.onOutput) {
    vm.onOutput(opts.onOutput);
  }

  if (fabric) {
    markers.push("FABRIC_NODE_ATTACHED");
    log(`FABRIC_NODE_ATTACHED name=${name} lanIp=${fabric.lanIp}`);
  }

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

  // Interim Ready: fabric proof only — not kubelet join (KubeSolo single-node).
  life.nodeReady(name, { interim: true });
  markers.push("NODE_WORKER_SPIKE_OK");
  markers.push("NODE_INTERIM_READY");
  log(`NODE_WORKER_SPIKE_OK name=${name} interim Ready (not kubelet join)`);

  let stopped = false;
  async function stop(reason = "stop") {
    if (stopped) return;
    stopped = true;
    life.nodeStop(name, reason);
    await safePoweroff(vm);
    fabric?.close();
    life.nodeAbsent(name, reason);
  }

  return {
    name,
    vm,
    state: () => life.nodes[name] || NodeState.Absent,
    life,
    markers,
    lanIp: fabric?.lanIp ?? null,
    fabricPath: fabric?.path ?? null,
    get elapsedMs() {
      return Math.round(performance.now() - t0);
    },
    stop,
  };
}
