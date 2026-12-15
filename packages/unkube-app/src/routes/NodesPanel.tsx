import { A, Navigate } from "@solidjs/router";
import { For, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "../components/LogsUiContext";
import { StatusChip } from "../components/StatusChip";

export default function NodesPanel() {
  const { session, snap } = useClusterSession();
  const logsUi = useLogsUi();
  const NodeState = session.NodeState;
  const CpState = session.CpState;
  const cpReady = () => snap().cpState === CpState.Ready;
  const cluster = () => snap().activeCluster;

  const rows = () => {
    const list: {
      name: string;
      role: string;
      state: string;
      lan: string | null;
      href: string;
      playable: boolean;
      logStream: string;
    }[] = [
      {
        name: "unkube-cp",
        role: `control-plane · ${cluster()?.flavor || "kubesolo"}`,
        state: snap().cpState,
        lan: snap().cpLanIp,
        href: "/cp",
        playable: false,
        logStream: "cp",
      },
    ];
    for (const name of session.DEFAULT_NODES) {
      const info = snap().nodeHandles[name];
      list.push({
        name,
        role: "worker · Dedicated Worker",
        state: snap().nodes[name] || NodeState.Absent,
        lan: info?.lanIp ?? null,
        href: `/nodes/${name}`,
        playable: true,
        logStream: name,
      });
    }
    return list;
  };

  return (
    <Show when={cluster()} fallback={<Navigate href="/clusters/new" />}>
      <header class="page-head">
        <h1>Nodes</h1>
        <p class="lead">
          CP guest plus worker kernels. Open logs focuses the bottom drawer —
          consoles are not duplicated above the fold.
        </p>
      </header>

      <div class="list-head">
        <span>Name</span>
        <span>State</span>
        <span>LAN</span>
        <span></span>
      </div>
      <div class="resource-list">
        <For each={rows()}>
          {(row) => (
            <div class="resource-row">
              <div>
                <div class="name">{row.name}</div>
                <div class="sub">{row.role}</div>
              </div>
              <div>
                <StatusChip label={row.state} state={row.state} />
              </div>
              <div class="meta">{row.lan ? `lan ${row.lan}` : "—"}</div>
              <div class="actions">
                {row.playable ? (
                  <>
                    <button
                      class="primary"
                      disabled={
                        !cpReady() ||
                        (snap().nodes[row.name] || NodeState.Absent) !==
                          NodeState.Absent
                      }
                      onClick={() => void session.playNode(row.name)}
                    >
                      Play
                    </button>
                    <button
                      class="danger"
                      disabled={
                        (snap().nodes[row.name] || NodeState.Absent) ===
                          NodeState.Absent ||
                        (snap().nodes[row.name] || NodeState.Absent) ===
                          NodeState.Stopping
                      }
                      onClick={() => void session.stopNode(row.name)}
                    >
                      Stop
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  onClick={() => logsUi.openLogs(row.logStream)}
                >
                  Open logs
                </button>
                <A href={row.href}>Open</A>
              </div>
            </div>
          )}
        </For>
      </div>
    </Show>
  );
}
