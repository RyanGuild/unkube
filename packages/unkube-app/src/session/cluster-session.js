/**
 * ClusterSession — owns CP + node Dedicated Workers outside the Solid router.
 *
 * Soft-nav must never dispose kernels. Only Boot/Stop (and document unload)
 * mutate lifetime. Preview uses in-process previewFetch (no BroadcastChannel).
 */
import {
  createLifecycle,
  CpState,
  NodeState,
} from "../../../unkernel-spike/cp/lifecycle.mjs";

async function loadCpGuest() {
  const { createCpGuestWeb } = await import(
    "../../../unkernel-spike/cp/create-cp-guest-web.js"
  );
  return createCpGuestWeb;
}

async function loadNodeGuest() {
  const { createNodeGuestWeb } = await import(
    "../../../unkernel-spike/cp/create-node-guest-web.js"
  );
  return createNodeGuestWeb;
}

async function loadCheckSupport() {
  const { checkSupport } = await import("unkernel/web");
  return checkSupport;
}

const LOG_CAP = 4000;
const DEFAULT_NODES = ["worker-1"];

function pushLog(buf, line) {
  buf.push(line);
  if (buf.length > LOG_CAP) buf.splice(0, buf.length - LOG_CAP);
}

/**
 * @param {{ onChange?: (snap: object) => void }} [opts]
 */
export function createClusterSession(opts = {}) {
  /** @type {Set<(snap: object) => void>} */
  const listeners = new Set();
  if (opts.onChange) listeners.add(opts.onChange);

  const cpLog = [];
  /** @type {Map<string, string[]>} */
  const nodeLogs = new Map();
  for (const n of DEFAULT_NODES) nodeLogs.set(n, []);
  /** @type {Map<string, string[]>} key = `${ns}/${name}` */
  const podLogs = new Map();
  podLogs.set("default/hello", []);

  /** @type {number} */ let navGeneration = 0;
  /** @type {any} */ let cp = null;
  /** @type {Map<string, any>} */
  const nodes = new Map();
  /** @type {{ ok: boolean, problems?: string[] } | null} */ let support = null;

  /** @type {{ id: string, name: string, flavor: "kubesolo" | "k3s", createdAt: number }[]} */
  let clusters = [];
  /** @type {string | null} */ let activeClusterId = null;

  const life = createLifecycle({
    onChange() {
      notify();
    },
  });

  function activeCluster() {
    return clusters.find((c) => c.id === activeClusterId) || null;
  }

  function snapshot() {
    return {
      cpState: life.cp,
      nodes: life.nodes,
      cpMarkers: cp?.markers?.slice() ?? [],
      cpLanIp: cp?.lanIp ?? null,
      cpFabricPath: cp?.fabricPath ?? null,
      hello: cp?.hello ?? null,
      nodeHandles: Object.fromEntries(
        [...nodes.entries()].map(([name, h]) => [
          name,
          {
            lanIp: h.lanIp,
            fabricPath: h.fabricPath,
            markers: h.markers?.slice() ?? [],
            elapsedMs: h.elapsedMs,
          },
        ]),
      ),
      cpLog: cpLog.slice(),
      nodeLogs: Object.fromEntries(
        [...nodeLogs.entries()].map(([k, v]) => [k, v.slice()]),
      ),
      podLogs: Object.fromEntries(
        [...podLogs.entries()].map(([k, v]) => [k, v.slice()]),
      ),
      support,
      navGeneration,
      sessionId: sessionId,
      clusters: clusters.map((c) => ({ ...c })),
      activeClusterId,
      activeCluster: activeCluster() ? { ...activeCluster() } : null,
    };
  }

  function notify() {
    const snap = snapshot();
    for (const fn of listeners) {
      try {
        fn(snap);
      } catch {
        /* ignore subscriber errors */
      }
    }
  }

  function appendCp(msg) {
    pushLog(cpLog, msg);
    notify();
  }

  function appendNode(name, msg) {
    let buf = nodeLogs.get(name);
    if (!buf) {
      buf = [];
      nodeLogs.set(name, buf);
    }
    pushLog(buf, msg);
    notify();
  }

  const sessionId = `session-${crypto.randomUUID()}`;

  const api = {
    life,
    CpState,
    NodeState,
    DEFAULT_NODES,
    get sessionId() {
      return sessionId;
    },
    /** Soft-nav bump — proves route changes do not recreate the session. */
    bumpNav() {
      navGeneration += 1;
      notify();
      return navGeneration;
    },
    subscribe(fn) {
      listeners.add(fn);
      fn(snapshot());
      return () => listeners.delete(fn);
    },
    snapshot,

    /**
     * Register a named cluster (KubeSolo or k3s). Does not boot kernels —
     * Boot CP / Play still required. Soft-nav never clears this registry.
     */
    createCluster({ name, flavor = "kubesolo" } = {}) {
      const trimmed = String(name || "").trim() || "local";
      const fl = flavor === "k3s" ? "k3s" : "kubesolo";
      const id = `cluster-${crypto.randomUUID().slice(0, 8)}`;
      const entry = {
        id,
        name: trimmed,
        flavor: fl,
        createdAt: Date.now(),
      };
      clusters = [...clusters, entry];
      activeClusterId = id;
      notify();
      return entry;
    },

    selectCluster(id) {
      if (!clusters.some((c) => c.id === id)) {
        throw new Error(`unknown cluster ${id}`);
      }
      activeClusterId = id;
      notify();
      return activeCluster();
    },

    async initSupport() {
      const checkSupport = await loadCheckSupport();
      support = await checkSupport();
      notify();
      return support;
    },

    async bootCp() {
      if (cp || life.cp === CpState.Booting || life.cp === CpState.Ready) {
        return cp;
      }
      const cluster = activeCluster();
      if (!cluster) {
        throw new Error("Create a cluster first (top bar → New cluster)");
      }
      if (cluster.flavor === "k3s") {
        appendCp(
          "ERR k3s gated — create a KubeSolo cluster until apiserver-build M4",
        );
        notify();
        throw new Error(
          "k3s not available yet — create a KubeSolo cluster to boot",
        );
      }
      cpLog.length = 0;
      appendCp(
        `Booting CP guest (Alpine + KubeSolo) for cluster “${cluster.name}”…`,
      );
      try {
        const createCpGuestWeb = await loadCpGuest();
        cp = await createCpGuestWeb({
          life,
          log: (m) => appendCp(String(m)),
          onOutput: (bytes) => {
            appendCp(new TextDecoder().decode(bytes));
          },
          onGatewayReady(h) {
            cp = h;
            notify();
            appendCp("PREVIEW_GATEWAY_ARMED");
          },
        });
        appendCp(
          `CP_BROWSER_BOOT_OK in ${cp.elapsedMs}ms lanIp=${cp.lanIp || "(none)"}`,
        );
        appendCp(`markers=${(cp.markers || []).join(",")}`);
        notify();
        return cp;
      } catch (e) {
        life.cpFail(String(e?.message || e));
        cp = null;
        appendCp(`ERR ${e?.stack || e}`);
        notify();
        throw e;
      }
    },

    async stopCp(reason = "ui-stop") {
      for (const name of [...nodes.keys()]) {
        await api.stopNode(name, reason);
      }
      if (!cp && life.cp === CpState.Absent) return;
      appendCp("Stopping CP…");
      try {
        if (cp) {
          await cp.stop(reason);
        } else {
          life.stopCluster(reason);
        }
      } catch (e) {
        appendCp(`ERR stop ${e}`);
      }
      cp = null;
      appendCp("CP stopped (Absent)");
      notify();
    },

    /**
     * Play node = spawn createKernel({ worker: true }) + fabric attach.
     * Does not open tabs.
     */
    async playNode(name = "worker-1") {
      if (nodes.has(name)) return nodes.get(name);
      try {
        life.nodePlay(name);
      } catch (e) {
        appendNode(name, `ERR ${e.message}`);
        notify();
        throw e;
      }
      appendNode(name, `Play ${name} → Dedicated Worker (createKernel worker:true)`);
      try {
        const createNodeGuestWeb = await loadNodeGuest();
        const handle = await createNodeGuestWeb({
          name,
          life,
          log: (m) => appendNode(name, String(m)),
          onOutput: (bytes) => {
            appendNode(name, new TextDecoder().decode(bytes));
          },
        });
        nodes.set(name, handle);
        appendNode(
          name,
          `NODE_WORKER_SPIKE_OK lanIp=${handle.lanIp || "(none)"} markers=${handle.markers.join(",")}`,
        );
        notify();
        return handle;
      } catch (e) {
        nodes.delete(name);
        life.nodeAbsent(name, String(e?.message || e));
        appendNode(name, `ERR ${e?.stack || e}`);
        notify();
        throw e;
      }
    },

    async stopNode(name, reason = "ui-stop") {
      const handle = nodes.get(name);
      appendNode(name, `Stopping ${name}…`);
      try {
        if (handle) {
          await handle.stop(reason);
        } else {
          life.nodeStop(name, reason);
          life.nodeAbsent(name, reason);
        }
      } catch (e) {
        appendNode(name, `ERR stop ${e}`);
        life.nodeAbsent(name, reason);
      }
      nodes.delete(name);
      appendNode(name, `${name} → Absent (CP untouched)`);
      notify();
    },

    /** In-process preview gateway (replaces BroadcastChannel for SPA panel). */
    async previewFetch(url) {
      if (!cp?.previewFetch) {
        const state = life.cp;
        throw new Error(
          state === CpState.Booting
            ? "CP still Booting — wait for PREVIEW_GATEWAY_ARMED"
            : "CP not Ready — Boot CP first",
        );
      }
      return cp.previewFetch(url);
    },

    /**
     * Fetch real pod logs via CP guest (apiserver /log, not CP dmesg).
     * @param {{ namespace?: string, name?: string, container?: string }} [opts]
     */
    async fetchPodLogs(opts = {}) {
      const namespace = opts.namespace || "default";
      const name = opts.name || "hello";
      const key = `${namespace}/${name}`;
      if (!cp?.podLogsFetch) {
        const state = life.cp;
        const msg =
          state === CpState.Booting
            ? "CP still Booting — wait for PREVIEW_GATEWAY_ARMED"
            : "CP not Ready — Boot CP first";
        podLogs.set(key, [msg]);
        notify();
        throw new Error(msg);
      }
      const result = await cp.podLogsFetch({
        namespace,
        name,
        container: opts.container || "web",
        tailLines: opts.tailLines || 200,
      });
      const text = String(result.body || "").replace(/\r\n/g, "\n");
      const lines = text.length ? text.split("\n") : [];
      if (result.statusLine) lines.unshift(result.statusLine);
      if (!lines.length) lines.push("(empty pod log body)");
      podLogs.set(key, lines);
      notify();
      return result;
    },

    getCpHandle() {
      return cp;
    },
    getNodeHandle(name) {
      return nodes.get(name) || null;
    },
  };

  return api;
}

/** Module singleton — created once for the SPA document. */
let singleton = null;

export function getClusterSession() {
  if (!singleton) singleton = createClusterSession();
  return singleton;
}

/** Test helper — reset singleton between unit tests. */
export function _resetClusterSessionForTests() {
  singleton = null;
}
