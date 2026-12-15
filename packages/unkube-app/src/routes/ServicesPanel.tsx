import { A, Navigate } from "@solidjs/router";
import { For, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { StatusChip } from "../components/StatusChip";

export default function ServicesPanel() {
  const { snap } = useClusterSession();
  const hello = () => snap().hello;

  const services = () => {
    const h = hello();
    if (!h) return [];
    return [
      {
        name: "hello",
        ns: "default",
        type: "NodePort",
        port: "80 → 30080",
        nodePort: h.nodePort || 30080,
        previewUrl: h.previewUrl || "http://127.0.0.1:80/",
        ok: Boolean(h.svcOk || h.httpOk),
      },
    ];
  };

  return (
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>Services · NodePorts</h1>
        <p class="lead">
          NodePort listings with in-SPA preview links through the CP guest
          gateway (until FABRIC_GUEST_TCP_OK).
        </p>
      </header>

      <Show
        when={services().length}
        fallback={
          <div class="resource-empty">
            No services yet — Boot CP to create the hello NodePort (:30080).
          </div>
        }
      >
        <div class="list-head">
          <span>Service</span>
          <span>Type</span>
          <span>Ports</span>
          <span></span>
        </div>
        <div class="resource-list">
          <For each={services()}>
            {(s) => (
              <div class="resource-row">
                <div>
                  <div class="name">
                    {s.ns}/{s.name}
                  </div>
                  <div class="sub">{s.previewUrl}</div>
                </div>
                <div>
                  <StatusChip
                    label={s.type}
                    state={s.ok ? "Ready" : "Pending"}
                  />
                </div>
                <div class="meta">{s.port}</div>
                <div class="actions">
                  <A
                    class="preview-link"
                    href={`/preview?url=${encodeURIComponent(s.previewUrl)}`}
                  >
                    Open preview →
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
