import { A, Navigate } from "@solidjs/router";
import { For, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "../components/LogsUiContext";
import { StatusChip } from "../components/StatusChip";

export default function PodsPanel() {
  const { snap } = useClusterSession();
  const logsUi = useLogsUi();
  const hello = () => snap().hello;

  const pods = () => {
    const h = hello();
    if (!h) return [];
    return [
      {
        name: "hello",
        ns: "default",
        node: "unkube-cp",
        image: "nginx:1.27-alpine",
        phase: h.podRunning ? "Running" : h.httpOk ? "Running*" : "Pending",
        ok: Boolean(h.podRunning || h.httpOk),
      },
    ];
  };

  return (
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>Pods</h1>
        <p class="lead">
          Workloads known to the ClusterSession (hello hostNetwork pod from CP
          boot). Live list expands as kubelet join lands.
        </p>
      </header>

      <Show
        when={pods().length}
        fallback={
          <div class="resource-empty">
            No pods yet — Boot CP and wait for hello markers. Use Open logs on
            the CP/node rows for streams.
          </div>
        }
      >
        <div class="list-head">
          <span>Pod</span>
          <span>Phase</span>
          <span>Node / image</span>
          <span></span>
        </div>
        <div class="resource-list">
          <For each={pods()}>
            {(p) => (
              <div class="resource-row">
                <div>
                  <div class="name">
                    {p.ns}/{p.name}
                  </div>
                  <div class="sub">hostNetwork · preview gateway</div>
                </div>
                <div>
                  <StatusChip
                    label={p.phase}
                    state={p.ok ? "Ready" : "Pending"}
                  />
                </div>
                <div class="meta">
                  {p.node}
                  <br />
                  <span class="sub">{p.image}</span>
                </div>
                <div class="actions">
                  <button
                    type="button"
                    onClick={() => logsUi.openLogs(`pod:${p.name}`)}
                  >
                    Open logs
                  </button>
                  <A class="preview-link" href="/preview">
                    Preview →
                  </A>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </Show>
  );
}
