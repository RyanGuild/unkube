import { A } from "@solidjs/router";
import { For } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { StatusChip } from "../components/StatusChip";

export default function ClusterOverview() {
  const { session, snap } = useClusterSession();
  const CpState = session.CpState;
  const NodeState = session.NodeState;

  const cpReady = () => snap().cpState === CpState.Ready;
  const nodeState = (name: string) => snap().nodes[name] || NodeState.Absent;
  const readyNodes = () =>
    session.DEFAULT_NODES.filter((n) => nodeState(n) === NodeState.Ready)
      .length;
  const hello = () => snap().hello;

  return (
    <>
      <header class="page-head">
        <h1>unkube</h1>
        <p class="lead">
          One SPA document owns CP and node Dedicated Workers. Soft-nav never
          stops kernels — only Play / Stop does.
        </p>
      </header>

      <div class="stat-strip">
        <div class="stat">
          <div class="label">Control plane</div>
          <div class={`value ${cpReady() ? "ok" : ""}`}>{snap().cpState}</div>
        </div>
        <div class="stat">
          <div class="label">Workers ready</div>
          <div class={`value ${readyNodes() ? "ok" : ""}`}>
            {readyNodes()}/{session.DEFAULT_NODES.length}
          </div>
        </div>
        <div class="stat">
          <div class="label">Hello HTTP</div>
          <div class={`value ${hello()?.httpOk ? "ok" : ""}`}>
            {hello()?.httpOk ? "ok" : "—"}
          </div>
        </div>
        <div class="stat">
          <div class="label">Nav gen</div>
          <div class="value">{snap().navGeneration}</div>
        </div>
      </div>

      <div class="row">
        <button
          class="primary"
          disabled={
            snap().cpState === CpState.Booting ||
            snap().cpState === CpState.Ready ||
            snap().support?.ok === false
          }
          onClick={() => void session.bootCp()}
        >
          Boot CP
        </button>
        <button
          class="danger"
          disabled={
            snap().cpState === CpState.Absent ||
            snap().cpState === CpState.Stopping
          }
          onClick={() => void session.stopCp()}
        >
          Stop cluster
        </button>
        <A href="/cp">CP console →</A>
        <A href="/preview">Preview →</A>
      </div>

      <div class="list-head">
        <span>Node</span>
        <span>State</span>
        <span>Fabric</span>
        <span></span>
      </div>
      <div class="resource-list">
        <For each={session.DEFAULT_NODES}>
          {(name) => {
            const st = () => nodeState(name);
            const info = () => snap().nodeHandles[name];
            return (
              <div class="resource-row">
                <div>
                  <div class="name">{name}</div>
                  <div class="sub">Dedicated Worker · createKernel</div>
                </div>
                <div>
                  <StatusChip label={st()} state={st()} />
                </div>
                <div class="meta">
                  {info()?.lanIp ? `lan ${info()!.lanIp}` : "—"}
                  {info()?.markers?.includes("NODE_WORKER_SPIKE_OK")
                    ? " · spike ok"
                    : ""}
                </div>
                <div class="actions">
                  <button
                    class="primary"
                    disabled={!cpReady() || st() !== NodeState.Absent}
                    onClick={() => void session.playNode(name)}
                  >
                    Play
                  </button>
                  <button
                    class="danger"
                    disabled={
                      st() === NodeState.Absent || st() === NodeState.Stopping
                    }
                    onClick={() => void session.stopNode(name)}
                  >
                    Stop
                  </button>
                  <A href={`/nodes/${name}`}>Open</A>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <p class="note">
        Session <code>{snap().sessionId.slice(0, 13)}…</code> survives route
        changes. KubeSolo remains single-node — extra workers are fabric proofs
        until k3s.
      </p>
    </>
  );
}
