import { Navigate, useParams } from "@solidjs/router";
import { Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "../components/LogsUiContext";
import { StatusChip } from "../components/StatusChip";

export default function NodePanel() {
  const params = useParams();
  const { session, snap } = useClusterSession();
  const logsUi = useLogsUi();
  const name = () => params.id || "worker-1";
  const NodeState = session.NodeState;
  const CpState = session.CpState;

  const st = () => snap().nodes[name()] || NodeState.Absent;
  const info = () => snap().nodeHandles[name()];

  return (
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>Node {name()}</h1>
        <p class="lead">
          Dedicated Worker kernel. Play / Stop here; stream output lives in the
          logs drawer.
        </p>
      </header>

      <div class="row">
        <button
          class="primary"
          disabled={
            snap().cpState !== CpState.Ready || st() !== NodeState.Absent
          }
          onClick={() => void session.playNode(name())}
        >
          Play
        </button>
        <button
          class="danger"
          disabled={st() === NodeState.Absent || st() === NodeState.Stopping}
          onClick={() => void session.stopNode(name())}
        >
          Stop
        </button>
        <button type="button" onClick={() => logsUi.openLogs(name())}>
          Open logs
        </button>
        <StatusChip label={st()} state={st()} />
        {info()?.lanIp ? (
          <span class="chip ok">lan {info()!.lanIp}</span>
        ) : null}
      </div>

      <p class="note">
        {(info()?.markers || []).join(", ") ||
          "Absent — Play when CP is Ready (interim Ready ≠ kubelet join)."}
      </p>
    </Show>
  );
}
