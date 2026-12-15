import { A } from "@solidjs/router";
import { For } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

export default function ClusterOverview() {
  const { session, snap } = useClusterSession();
  const CpState = session.CpState;
  const NodeState = session.NodeState;

  const cpReady = () => snap().cpState === CpState.Ready;
  const nodeState = (name: string) => snap().nodes[name] || NodeState.Absent;

  return (
    <>
      <h1>Cluster</h1>
      <p class="lead">
        One SPA document owns CP and node Dedicated Workers. Soft-nav never
        stops kernels — only Play/Stop does.
      </p>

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
        <A href="/cp">Open CP console →</A>
      </div>

      <div class="grid nodes">
        <For each={session.DEFAULT_NODES}>
          {(name) => {
            const st = () => nodeState(name);
            const info = () => snap().nodeHandles[name];
            return (
              <div class="node-row">
                <div>
                  <h2>{name}</h2>
                  <div class="sub">
                    {st()}
                    {info()?.lanIp ? ` · lan ${info()!.lanIp}` : ""}
                    {info()?.markers?.includes("NODE_WORKER_SPIKE_OK")
                      ? " · NODE_WORKER_SPIKE_OK"
                      : ""}
                  </div>
                </div>
                <div class="row" style={{ margin: 0 }}>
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
                  <A href={`/nodes/${name}`}>Console</A>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <p class="note">
        Session id <code>{snap().sessionId.slice(0, 13)}…</code> · nav
        generation <code>{snap().navGeneration}</code> (increments on route
        change; kernels stay alive). KubeSolo remains single-node — extra
        workers are fabric/concurrency proofs until k3s.
      </p>
    </>
  );
}
