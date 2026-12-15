import { Navigate } from "@solidjs/router";
import { Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "../components/LogsUiContext";
import { StatusChip } from "../components/StatusChip";

export default function CpPanel() {
  const { session, snap } = useClusterSession();
  const logsUi = useLogsUi();
  const CpState = session.CpState;
  const cluster = () => snap().activeCluster;
  const canBoot = () =>
    cluster()?.flavor === "kubesolo" &&
    snap().cpState !== CpState.Booting &&
    snap().cpState !== CpState.Ready &&
    snap().support?.ok !== false;

  return (
    <Show when={cluster()} fallback={<Navigate href="/clusters/new" />}>
      <header class="page-head">
        <h1>Control plane</h1>
        <p class="lead">
          Alpine + KubeSolo via <code>createKernel(&#123; worker: true &#125;)</code>.
          Use Open logs for the live stream — not duplicated in this pane.
        </p>
      </header>

      <div class="row">
        <button
          class="primary"
          disabled={!canBoot()}
          onClick={() => void session.bootCp()}
        >
          Boot
        </button>
        <button
          class="danger"
          disabled={
            snap().cpState === CpState.Absent ||
            snap().cpState === CpState.Stopping
          }
          onClick={() => void session.stopCp()}
        >
          Stop
        </button>
        <button type="button" onClick={() => logsUi.openLogs("cp")}>
          Open logs
        </button>
        <StatusChip label={snap().cpState} state={snap().cpState} />
        {snap().cpLanIp ? (
          <span class="chip ok">lan {snap().cpLanIp}</span>
        ) : null}
      </div>

      <p class="note">
        Markers: {(snap().cpMarkers || []).join(", ") || "(none)"}
      </p>
    </Show>
  );
}
