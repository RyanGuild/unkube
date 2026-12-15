import { useParams } from "@solidjs/router";
import { useClusterSession } from "../session/ClusterSessionContext";
import { Console } from "../components/Console";
import { StatusChip } from "../components/StatusChip";

export default function NodePanel() {
  const params = useParams();
  const { session, snap } = useClusterSession();
  const name = () => params.id || "worker-1";
  const NodeState = session.NodeState;
  const CpState = session.CpState;

  const st = () => snap().nodes[name()] || NodeState.Absent;
  const logs = () => snap().nodeLogs[name()] || [];
  const info = () => snap().nodeHandles[name()];

  return (
    <>
      <header class="page-head">
        <h1>Node {name()}</h1>
        <p class="lead">
          Dedicated Worker kernel (not a browser tab). Play spawns the worker;
          Stop poweroffs + terminates it. CP stays up.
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
        <StatusChip label={st()} state={st()} />
        {info()?.lanIp ? <span class="chip ok">lan {info()!.lanIp}</span> : null}
      </div>

      <Console lines={logs} />

      <p class="note">
        {(info()?.markers || []).join(", ") ||
          "Absent — Play when CP is Ready (interim Ready ≠ kubelet join)."}
      </p>
    </>
  );
}
