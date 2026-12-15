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
  COREDNS_PROBE_SCRIPT,
  CONTAINERS_PROBE_SCRIPT,
  IMAGE_IMPORT_SCRIPT,
  HELLO_APPLY_SCRIPT,
  helloPreviewFetchScript,
  podLogsFetchScript,
  registryMirrorScript,
  registryPullScript,
  manifest,
} from "./guest-scripts.mjs";
import { createLifecycle } from "./lifecycle.mjs";
import { attachFabricNet } from "./attach-fabric-net.js";
import { LIVE_PULL_IMAGE } from "./registry-bridge.js";
import { liveProxyPullToOciTar } from "./live-proxy-pull.js";
import preloadImages from "./preload-images.json" with { type: "json" };

const PRELOAD_IMAGES = preloadImages.images;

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
 * @param {(handle: object) => void} [opts.onGatewayReady] fired right after
 *   apiserver Ready so preview BroadcastChannel can fetch before workload probes finish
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

  const markers = [];

  log("loading KubeSolo binary…");
  const binary = await loadKubeSoloBinary(opts.kubesoloUrl);
  const hostFs = new MemoryFs();
  hostFs.writeFile("/kubesolo", binary, { mode: 0o755 });
  // Static curl for authenticated apiserver probes (CoreDNS / containers).
  try {
    const curlRes = await fetch(opts.curlUrl || "/artifacts/curl");
    if (curlRes.ok) {
      hostFs.writeFile("/curl", new Uint8Array(await curlRes.arrayBuffer()), {
        mode: 0o755,
      });
      log("mounted /mnt/host/curl (static musl)");
    } else {
      log(
        `WARN: /artifacts/curl missing (HTTP ${curlRes.status}) — run npm run artifacts:ensure`,
      );
    }
  } catch (e) {
    log(`WARN: could not load curl artifact: ${e?.message || e}`);
  }

  // Static ctr for importing preloaded image tars (KubeSolo guest has no ctr on PATH).
  try {
    const ctrRes = await fetch(opts.ctrUrl || "/artifacts/ctr");
    if (ctrRes.ok) {
      hostFs.writeFile("/ctr", new Uint8Array(await ctrRes.arrayBuffer()), {
        mode: 0o755,
      });
      log("mounted /mnt/host/ctr (static containerd CLI)");
    } else {
      log(
        `WARN: /artifacts/ctr missing (HTTP ${ctrRes.status}) — run npm run artifacts:ensure`,
      );
    }
  } catch (e) {
    log(`WARN: could not load ctr artifact: ${e?.message || e}`);
  }

  // Preloaded OCI/docker tars → guest containerd (IfNotPresent; Wisp stub ok).
  let preloadMounted = 0;
  for (const img of PRELOAD_IMAGES) {
    const url = opts.imagesBaseUrl
      ? `${String(opts.imagesBaseUrl).replace(/\/$/, "")}/${img.file}`
      : `/artifacts/images/${img.file}`;
    try {
      const res = await fetch(url);
      if (!res.ok) {
        log(`WARN: preload ${img.file} missing (HTTP ${res.status}) — run npm run images:ensure`);
        continue;
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      hostFs.writeFile(`/images/${img.file}`, bytes, { mode: 0o644 });
      preloadMounted++;
      log(`mounted /mnt/host/images/${img.file} (${bytes.byteLength} B)`);
    } catch (e) {
      log(`WARN: could not load ${img.file}: ${e?.message || e}`);
    }
  }
  if (preloadMounted > 0) markers.push("IMAGE_TARS_MOUNTED");

  // Live pull a non-preloaded image via isomorphic /v2 (KubeSolo ctr lacks
  // Streaming RPC, so guest `ctr pull` cannot work — host fetch + import --local).
  let livePull = null;
  if (opts.liveRegistryPull !== false) {
    try {
      livePull = await liveProxyPullToOciTar({
        log: (m) => log(m),
        proxyBase: opts.registryProxyBase,
      });
      hostFs.writeFile(`/images/${livePull.file}`, livePull.tar, { mode: 0o644 });
      markers.push("REGISTRY_LIVE_TAR_MOUNTED");
      log(
        `mounted /mnt/host/images/${livePull.file} (${livePull.tar.byteLength} B) via /v2 live pull`,
      );
    } catch (e) {
      log(`WARN: live registry pull failed: ${e?.message || e}`);
      markers.push("REGISTRY_LIVE_TAR_FAIL");
    }
  }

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

  // Preview gateway must arm as soon as apiserver is Ready — not after the
  // long image/registry/CoreDNS/hello tail. Otherwise preview Load fails with
  // "CP not Ready" while the term already shows FABRIC + Ready.
  let hello = {
    nodePort: 30080,
    svcOk: false,
    podRunning: false,
    httpOk: false,
    ingressStubOk: false,
    previewUrl: "http://127.0.0.1:80/",
  };
  let kubeconfig = null;
  let corednsOk = false;
  let stopped = false;

  async function previewFetch(url = hello.previewUrl || `http://127.0.0.1:80/`) {
    const r = await guest(vm, helloPreviewFetchScript(url), { timeout: 30_000 });
    const out = String(r.stdout || "");
    // Guest/curl stdout may use CRLF — require optional \r so body is not empty
    // while PREVIEW_FETCH_OK still matches (iframe would then fall back to scraps).
    const bodyMatch = out.match(
      /PREVIEW_BODY_BEGIN\r?\n([\s\S]*?)\r?\nPREVIEW_BODY_END/,
    );
    return {
      ok: /PREVIEW_FETCH_OK/.test(out) || r.exitCode === 0,
      statusLine: out.split(/\r?\n/).find((l) => /PREVIEW_FETCH_RC=/.test(l)) || "",
      body: bodyMatch ? bodyMatch[1] : "",
      raw: out,
    };
  }

  /** kubectl logs equivalent via apiserver (with ctr/file fallback). */
  async function podLogsFetch(opts = {}) {
    const r = await guest(vm, podLogsFetchScript(opts), { timeout: 30_000 });
    const out = String(r.stdout || "");
    const bodyMatch = out.match(
      /POD_LOGS_BODY_BEGIN\r?\n([\s\S]*?)\r?\nPOD_LOGS_BODY_END/,
    );
    return {
      ok: /POD_LOGS_OK/.test(out),
      statusLine:
        out.split(/\r?\n/).find((l) => /POD_LOGS_(OK|EMPTY|API_MISS|FAIL)/.test(l)) ||
        "",
      body: bodyMatch ? bodyMatch[1] : "",
      raw: out,
    };
  }

  async function stop(reason = "stop") {
    if (stopped) return;
    stopped = true;
    life.cpStop(reason);
    await safePoweroff(vm);
    fabric?.close();
    life.cpAbsent(reason);
  }

  const handle = {
    vm,
    state: () => life.cp,
    life,
    markers,
    get kubeconfigPath() {
      return manifest.kubesolo.kubeconfigPath;
    },
    get kubeconfig() {
      return kubeconfig;
    },
    versionBody,
    lanIp: fabric?.lanIp ?? null,
    fabricPath: fabric?.path ?? null,
    get corednsOk() {
      return corednsOk;
    },
    hello,
    get elapsedMs() {
      return Math.round(performance.now() - t0);
    },
    stop,
    previewFetch,
    podLogsFetch,
    async probe() {
      const r = await guest(vm, PROBE_SCRIPT, { timeout: 60_000 });
      return r.exitCode === 0;
    },
  };

  // Publish gateway immediately so BroadcastChannel Load works mid-boot.
  if (typeof opts.onGatewayReady === "function") {
    try {
      opts.onGatewayReady(handle);
      markers.push("PREVIEW_GATEWAY_ARMED");
      log("PREVIEW_GATEWAY_ARMED (apiserver Ready; workloads still probing)");
    } catch (e) {
      log(`onGatewayReady failed: ${e?.message || e}`);
    }
  }

  const kc = await guest(vm, KUBECONFIG_CAPTURE_SCRIPT);
  kubeconfig = parseKubeconfig(kc.stdout);

  // Import preloaded images into guest containerd before workload probes.
  if (preloadMounted > 0) {
    const imp = await guest(vm, IMAGE_IMPORT_SCRIPT, { timeout: 180_000 });
    const iout = String(imp.stdout || "");
    for (const line of iout.split("\n").filter((l) =>
      /IMAGE_|CTR_|IMPORT|IMPORTING|COPY_|unpack|failed|error/i.test(l),
    )) {
      log(line);
    }
    if (/IMAGE_PRELOAD_OK/.test(iout)) markers.push("IMAGE_PRELOAD_OK");
    else if (/IMAGE_IMPORT_FAIL|IMAGE_IMPORT_BLOCKED/.test(iout)) {
      markers.push("IMAGE_IMPORT_FAIL");
    }
  }

  // Live registry-proxy path: bridge ping + hosts.toml + import live tar + Pod.
  {
    const mir = await guest(vm, registryMirrorScript(), { timeout: 60_000 });
    const mout = String(mir.stdout || "");
    for (const line of mout.split("\n").filter((l) =>
      /REGISTRY_|BRIDGE_|CERTS_|WROTE|CONFIG_PATH|FOUND_CFG|CONFIG_PATH_VALUE/.test(l),
    )) {
      log(line);
    }
    if (/REGISTRY_BRIDGE_PING_OK/.test(mout)) markers.push("REGISTRY_BRIDGE_PING_OK");
    if (/REGISTRY_MIRROR_END/.test(mout)) markers.push("REGISTRY_MIRROR_OK");

    const pull = await guest(
      vm,
      registryPullScript({
        image: LIVE_PULL_IMAGE,
        liveTarFile: livePull?.file || "live-busybox.tar",
      }),
      { timeout: 300_000 },
    );
    const pout = String(pull.stdout || "");
    for (const line of pout.split("\n").filter((l) =>
      /REGISTRY_|CTR_PULL|LIVE_PULL|LIVE_POD|LIVE_PHASE|LIVE_REASON|BRIDGE_|IMPORT_LIVE|STREAMING/.test(
        l,
      ),
    )) {
      log(line);
    }
    if (/REGISTRY_PULL_OK/.test(pout)) markers.push("REGISTRY_PULL_OK");
    else if (/REGISTRY_PULL_FAIL/.test(pout)) markers.push("REGISTRY_PULL_FAIL");
    if (/LIVE_PULL_POD_RUNNING/.test(pout)) markers.push("LIVE_PULL_POD_RUNNING");
  }

  // M-a: CoreDNS objects (+ optional dig). KubeSolo deploys after kubelet; poll.
  // CoreDNS pods use the same kwnet/fabric host network as the CP guest.
  const corednsTimeoutMs = opts.corednsTimeoutMs ?? 180_000;
  const corednsDeadline = performance.now() + corednsTimeoutMs;
  let corednsAttempt = 0;
  let corednsDetail = "";
  while (performance.now() < corednsDeadline) {
    corednsAttempt++;
    const cd = await guest(vm, COREDNS_PROBE_SCRIPT, { timeout: 90_000 });
    const out = String(cd.stdout || "");
    corednsDetail = out
      .split("\n")
      .filter((l) =>
        /COREDNS_|DIG_|NSLOOKUP_|SVC_|DEP_|POD_|K8S_PREP|FAIL/.test(l),
      )
      .slice(-20)
      .join(" | ");
    log(`coredns#${corednsAttempt}: ${corednsDetail || `(exit ${cd.exitCode})`}`);
    if (cd.exitCode === 0 && /COREDNS_IN_GUEST_OK/.test(out)) {
      corednsOk = true;
      markers.push("COREDNS_IN_GUEST_OK");
      if (/COREDNS_DIG_OK/.test(out)) markers.push("COREDNS_DIG_OK");
      if (/COREDNS_POD_RUNNING/.test(out)) markers.push("COREDNS_POD_RUNNING");
      log("COREDNS_IN_GUEST_OK");
      break;
    }
    await new Promise((r) => setTimeout(r, 8000));
  }
  if (!corednsOk) {
    markers.push("COREDNS_IN_GUEST_FAIL");
    log(
      `COREDNS_IN_GUEST_FAIL after ${corednsAttempt} attempts — ${corednsDetail || "see guest log"}`,
    );
  }

  // M-b: overlay + pull/container snapshot (honest blockers).
  const boxes = await guest(vm, CONTAINERS_PROBE_SCRIPT, { timeout: 120_000 });
  const bout = String(boxes.stdout || "");
  const boxLines = bout
    .split("\n")
    .filter((l) =>
      /OVERLAY_|PAUSE_|CONTAINER_|SOME_PODS|NO_RUNNING|CTR_|CRICTL_|CONTAINERS_PROBE|MODPROBE|NODES:/.test(
        l,
      ),
    )
    .slice(0, 40);
  for (const line of boxLines) log(line);
  if (/OVERLAY_OK/.test(bout)) markers.push("OVERLAY_OK");
  if (/OVERLAY_BLOCKED/.test(bout)) markers.push("OVERLAY_BLOCKED");
  if (/IMAGE_PULL_BLOCKED/.test(bout) || /COREDNS_IMAGE_PULL_BLOCKED/.test(bout)) {
    markers.push("IMAGE_PULL_BLOCKED");
  }
  if (/PAUSE_POD_RUNNING/.test(bout) || /CONTAINER_PROBE_OK/.test(bout)) {
    markers.push("CONTAINER_PROBE_OK");
  } else {
    markers.push("CONTAINER_PROBE_BLOCKED");
  }
  if (/SOME_PODS_RUNNING/.test(bout)) markers.push("SOME_PODS_RUNNING");
  // Re-check CoreDNS Running after import (probe may have passed on objects only).
  if (!markers.includes("COREDNS_POD_RUNNING")) {
    const cd2 = await guest(vm, COREDNS_PROBE_SCRIPT, { timeout: 90_000 });
    const cd2out = String(cd2.stdout || "");
    if (/COREDNS_POD_RUNNING/.test(cd2out)) {
      markers.push("COREDNS_POD_RUNNING");
      log("COREDNS_POD_RUNNING");
    }
    if (/COREDNS_DIG_OK/.test(cd2out) && !markers.includes("COREDNS_DIG_OK")) {
      markers.push("COREDNS_DIG_OK");
      log("COREDNS_DIG_OK");
    }
  }

  // Hello-world Deployment + NodePort (:30080) + stub Ingress object.
  {
    const hw = await guest(vm, HELLO_APPLY_SCRIPT, { timeout: 240_000 });
    const hout = String(hw.stdout || "");
    for (const line of hout.split("\n").filter((l) => /HELLO_|K8S_POST_HTTP/.test(l))) {
      log(line);
    }
    if (/HELLO_SVC_OK/.test(hout) || /HELLO_NODEPORT_OK/.test(hout)) {
      markers.push("HELLO_NODEPORT_OK");
      hello.svcOk = true;
    }
    if (/HELLO_POD_RUNNING/.test(hout)) {
      markers.push("HELLO_POD_RUNNING");
      hello.podRunning = true;
    }
    if (/HELLO_HTTP_OK/.test(hout) || /HELLO_WORLD_OK/.test(hout)) {
      markers.push("HELLO_WORLD_OK");
      hello.httpOk = true;
    }
    if (/HELLO_ING_STUB_OK/.test(hout)) {
      markers.push("HELLO_ING_STUB_OK");
      hello.ingressStubOk = true;
    }
    if (/HELLO_CTR_FALLBACK/.test(hout) && hello.httpOk) {
      markers.push("HELLO_CTR_FALLBACK");
    }
    const np = hout.match(/HELLO_NODEPORT=(\d+)/);
    if (np) hello.nodePort = Number(np[1]);
    const pu = hout.match(/HELLO_PREVIEW_URL=(\S+)/);
    if (pu) hello.previewUrl = pu[1];
  }

  // Re-announce after hello markers so preview chips pick up httpOk / URL.
  if (typeof opts.onGatewayReady === "function") {
    try {
      opts.onGatewayReady(handle);
    } catch {
      /* ignore */
    }
  }

  return handle;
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
