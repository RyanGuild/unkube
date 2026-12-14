/**
 * Play / Stop ↔ boot lifecycle state machine (plan M2).
 *
 * CP:  Absent → Booting → Ready → Stopping → Absent
 * Node: Absent → TabOpen → Booting → Joining → Ready → Stopping → Absent
 *
 * Cross-tab fabric join (Joining→Ready for workers) is blocked until
 * FABRIC_GUEST_TCP_OK or a k3s multi-node CP (M3/M4). Worker states still
 * advance for UX contract testing.
 */

export const CpState = Object.freeze({
  Absent: "Absent",
  Booting: "Booting",
  Ready: "Ready",
  Stopping: "Stopping",
});

export const NodeState = Object.freeze({
  Absent: "Absent",
  TabOpen: "TabOpen",
  Booting: "Booting",
  Joining: "Joining",
  Ready: "Ready",
  Stopping: "Stopping",
});

const CP_TRANSITIONS = {
  [CpState.Absent]: new Set([CpState.Booting]),
  [CpState.Booting]: new Set([CpState.Ready, CpState.Stopping, CpState.Absent]),
  [CpState.Ready]: new Set([CpState.Stopping]),
  [CpState.Stopping]: new Set([CpState.Absent]),
};

const NODE_TRANSITIONS = {
  [NodeState.Absent]: new Set([NodeState.TabOpen, NodeState.Booting]),
  [NodeState.TabOpen]: new Set([NodeState.Booting, NodeState.Stopping, NodeState.Absent]),
  [NodeState.Booting]: new Set([NodeState.Joining, NodeState.Ready, NodeState.Stopping, NodeState.Absent]),
  [NodeState.Joining]: new Set([NodeState.Ready, NodeState.Stopping, NodeState.Absent]),
  [NodeState.Ready]: new Set([NodeState.Stopping]),
  [NodeState.Stopping]: new Set([NodeState.Absent]),
};

function assertTransition(map, from, to, kind) {
  if (!map[from]?.has(to)) {
    throw new Error(`invalid ${kind} transition ${from} → ${to}`);
  }
}

/**
 * @typedef {{ type: 'cp'|'node', state: string, name?: string, reason?: string, at: number }} LifecycleEvent
 */

export function createLifecycle({ onChange } = {}) {
  /** @type {string} */
  let cp = CpState.Absent;
  /** @type {Map<string, string>} */
  const nodes = new Map();
  /** @type {LifecycleEvent[]} */
  const log = [];

  function emit(evt) {
    log.push(evt);
    onChange?.(evt, snapshot());
  }

  function snapshot() {
    return {
      cp,
      nodes: Object.fromEntries(nodes),
      log: log.slice(),
    };
  }

  return {
    get cp() {
      return cp;
    },
    get nodes() {
      return Object.fromEntries(nodes);
    },
    snapshot,
    events: () => log.slice(),

    /** Begin CP boot (Play / autostart). Idempotent if already Booting/Ready. */
    cpBoot() {
      if (cp === CpState.Booting || cp === CpState.Ready) return cp;
      assertTransition(CP_TRANSITIONS, cp, CpState.Booting, "cp");
      cp = CpState.Booting;
      emit({ type: "cp", state: cp, at: Date.now() });
      return cp;
    },

    /** Mark CP Ready after /version probe. */
    cpReady() {
      if (cp === CpState.Ready) return cp;
      assertTransition(CP_TRANSITIONS, cp, CpState.Ready, "cp");
      cp = CpState.Ready;
      emit({ type: "cp", state: cp, at: Date.now() });
      return cp;
    },

    /**
     * Stop CP. Idempotent from Absent/Stopping.
     * @param {string} [reason]
     */
    cpStop(reason = "stop") {
      if (cp === CpState.Absent || cp === CpState.Stopping) return cp;
      assertTransition(CP_TRANSITIONS, cp, CpState.Stopping, "cp");
      cp = CpState.Stopping;
      emit({ type: "cp", state: cp, reason, at: Date.now() });
      return cp;
    },

    /** Finish teardown (poweroff complete / resources freed). */
    cpAbsent(reason = "stopped") {
      if (cp === CpState.Absent) return cp;
      if (cp !== CpState.Stopping && cp !== CpState.Booting) {
        assertTransition(CP_TRANSITIONS, cp, CpState.Stopping, "cp");
        cp = CpState.Stopping;
        emit({ type: "cp", state: cp, reason, at: Date.now() });
      }
      cp = CpState.Absent;
      emit({ type: "cp", state: cp, reason, at: Date.now() });
      return cp;
    },

    /** Fail boot → Absent (timeout, probe fail). */
    cpFail(reason) {
      if (cp === CpState.Absent) return cp;
      cp = CpState.Absent;
      emit({ type: "cp", state: cp, reason: reason || "fail", at: Date.now() });
      return cp;
    },

    /**
     * Worker Play: open tab / begin boot. Requires CP Ready (or queue=true).
     * @param {string} name
     * @param {{ requireCp?: boolean, queue?: boolean }} [opts]
     */
    nodePlay(name, { requireCp = true, queue = false } = {}) {
      if (requireCp && cp !== CpState.Ready) {
        if (!queue) {
          throw new Error(`CP not Ready (state=${cp}); refuse worker Play for ${name}`);
        }
      }
      const cur = nodes.get(name) || NodeState.Absent;
      if (
        cur === NodeState.TabOpen ||
        cur === NodeState.Booting ||
        cur === NodeState.Joining ||
        cur === NodeState.Ready
      ) {
        return cur;
      }
      assertTransition(NODE_TRANSITIONS, cur, NodeState.TabOpen, "node");
      nodes.set(name, NodeState.TabOpen);
      emit({ type: "node", name, state: NodeState.TabOpen, at: Date.now() });
      return NodeState.TabOpen;
    },

    nodeBooting(name) {
      const cur = nodes.get(name) || NodeState.Absent;
      if (cur === NodeState.Booting) return cur;
      const from = cur === NodeState.Absent ? NodeState.Absent : cur;
      assertTransition(NODE_TRANSITIONS, from, NodeState.Booting, "node");
      nodes.set(name, NodeState.Booting);
      emit({ type: "node", name, state: NodeState.Booting, at: Date.now() });
      return NodeState.Booting;
    },

    nodeJoining(name) {
      const cur = nodes.get(name) || NodeState.Absent;
      if (cur === NodeState.Joining) return cur;
      assertTransition(NODE_TRANSITIONS, cur, NodeState.Joining, "node");
      nodes.set(name, NodeState.Joining);
      emit({ type: "node", name, state: NodeState.Joining, at: Date.now() });
      return NodeState.Joining;
    },

    /**
     * Mark worker Ready. Until fabric/k3s, callers should only use this for
     * shell-only / UX interim (document as non-join).
     */
    nodeReady(name, { interim = false } = {}) {
      const cur = nodes.get(name) || NodeState.Absent;
      if (cur === NodeState.Ready) return cur;
      assertTransition(NODE_TRANSITIONS, cur, NodeState.Ready, "node");
      nodes.set(name, NodeState.Ready);
      emit({
        type: "node",
        name,
        state: NodeState.Ready,
        reason: interim ? "interim-shell" : undefined,
        at: Date.now(),
      });
      return NodeState.Ready;
    },

    /** Idempotent Stop. */
    nodeStop(name, reason = "stop") {
      const cur = nodes.get(name) || NodeState.Absent;
      if (cur === NodeState.Absent || cur === NodeState.Stopping) return cur;
      assertTransition(NODE_TRANSITIONS, cur, NodeState.Stopping, "node");
      nodes.set(name, NodeState.Stopping);
      emit({ type: "node", name, state: NodeState.Stopping, reason, at: Date.now() });
      return NodeState.Stopping;
    },

    nodeAbsent(name, reason = "stopped") {
      const cur = nodes.get(name);
      if (!cur || cur === NodeState.Absent) {
        nodes.set(name, NodeState.Absent);
        return NodeState.Absent;
      }
      if (cur !== NodeState.Stopping) {
        nodes.set(name, NodeState.Stopping);
        emit({ type: "node", name, state: NodeState.Stopping, reason, at: Date.now() });
      }
      nodes.set(name, NodeState.Absent);
      emit({ type: "node", name, state: NodeState.Absent, reason, at: Date.now() });
      return NodeState.Absent;
    },

    /** Infra Stop cluster: stop all workers then CP. */
    stopCluster(reason = "cluster-stop") {
      for (const name of [...nodes.keys()]) {
        const cur = nodes.get(name);
        if (cur && cur !== NodeState.Absent) {
          this.nodeStop(name, reason);
          this.nodeAbsent(name, reason);
        }
      }
      if (cp !== CpState.Absent) {
        this.cpStop(reason);
        this.cpAbsent(reason);
      }
      return snapshot();
    },
  };
}
