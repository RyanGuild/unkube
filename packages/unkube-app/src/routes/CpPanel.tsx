import { useClusterSession } from "../session/ClusterSessionContext";
import { Console } from "../components/Console";
import { StatusChip } from "../components/StatusChip";

export default function CpPanel() {
  const { session, snap } = useClusterSession();
  const CpState = session.CpState;

  return (
    <>
      <header class="page-head">
        <h1>Control plane</h1>
        <p class="lead">
          Alpine + KubeSolo via <code>createKernel(&#123; worker: true &#125;)</code>.
          Leaving this route does not Stop the guest — use the logs tray for a
          live tail while you browse.
        </p>
      </header>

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
        <StatusChip label={snap().cpState} state={snap().cpState} />
        {snap().cpLanIp ? (
          <span class="chip ok">lan {snap().cpLanIp}</span>
        ) : null}
      </div>

      <Console lines={() => snap().cpLog} />

      <p class="note">
        Markers: {(snap().cpMarkers || []).join(", ") || "(none)"}
      </p>
    </>
  );
}
