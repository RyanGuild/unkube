import { A, Navigate } from "@solidjs/router";
import { For, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "../components/LogsUiContext";
import { StatusChip } from "../components/StatusChip";

export default function ClusterOverview() {
  const { session, snap } = useClusterSession();
  const logsUi = useLogsUi();
  const CpState = session.CpState;
  const NodeState = session.NodeState;

  const cluster = () => snap().activeCluster;
  const cpReady = () => snap().cpState === CpState.Ready;
  const nodeState = (name: string) => snap().nodes[name] || NodeState.Absent;
  const readyNodes = () =>
    session.DEFAULT_NODES.filter((n) => nodeState(n) === NodeState.Ready)
      .length;
  const hello = () => snap().hello;
  const canBoot = () =>
    cluster()?.flavor === "kubesolo" &&
    snap().cpState !== CpState.Booting &&
    snap().cpState !== CpState.Ready &&
    snap().support?.ok !== false;

  return (
    <Show
      when={cluster()}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>{cluster()!.name}</h1>
        <p class="lead">
          {cluster()!.flavor === "kubesolo"
            ? "KubeSolo control plane in this document. Soft-nav never stops kernels — only Boot / Stop / Play do."
            : "k3s is listed for multi-worker later — Boot is gated until apiserver-build M4. Create a KubeSolo cluster to run now."}
        </p>
      </header>

      <div class="stat-strip">
        <div class="stat">
          <div class="label">Flavor</div>
          <div class="value">{cluster()!.flavor}</div>
        </div>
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
      </div>

      <div class="row">
        <button
          class="primary"
          disabled={!canBoot()}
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
        <button type="button" onClick={() => logsUi.openLogs("cp")}>
          Open logs
        </button>
        <A href="/preview">Preview →</A>
      </div>

      <div class="list-head">
        <span>Node</span>
        <span>State</span>
        <span>Fabric</span>
        <span></span>
      </div>
      <div class="resource-list">
        <div class="resource-row">
          <div>
            <div class="name">unkube-cp</div>
            <div class="sub">control-plane · {cluster()!.flavor}</div>
          </div>
          <div>
            <StatusChip label={snap().cpState} state={snap().cpState} />
          </div>
          <div class="meta">
            {snap().cpLanIp ? `lan ${snap().cpLanIp}` : "—"}
          </div>
          <div class="actions">
            <button type="button" onClick={() => logsUi.openLogs("cp")}>
              Open logs
            </button>
            <A href="/cp">Open</A>
          </div>
        </div>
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
                  <button type="button" onClick={() => logsUi.openLogs(name)}>
                    Open logs
                  </button>
                  <A href={`/nodes/${name}`}>Open</A>
                </div>
              </div>
            );
          }}
        </For>
      </div>
    </Show>
  );
}
