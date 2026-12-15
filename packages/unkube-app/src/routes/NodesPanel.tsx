import { A } from "@solidjs/router";
import { For } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { StatusChip } from "../components/StatusChip";

export default function NodesPanel() {
  const { session, snap } = useClusterSession();
  const NodeState = session.NodeState;
  const CpState = session.CpState;
  const cpReady = () => snap().cpState === CpState.Ready;

  const rows = () => {
    const list: {
      name: string;
      role: string;
      state: string;
      lan: string | null;
      href: string;
      playable: boolean;
    }[] = [
      {
        name: "unkube-cp",
        role: "control-plane · KubeSolo",
        state: snap().cpState,
        lan: snap().cpLanIp,
        href: "/cp",
        playable: false,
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
      });
    }
    return list;
  };

  return (
    <>
      <header class="page-head">
        <h1>Nodes</h1>
        <p class="lead">
          CP guest plus worker kernels. Play spawns a Dedicated Worker; Stop
          tears it down without touching other guests.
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
                <A href={row.href}>Open</A>
              </div>
            </div>
          )}
        </For>
      </div>
    </>
  );
}
