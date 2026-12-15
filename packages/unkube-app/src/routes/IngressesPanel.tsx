import { A, Navigate } from "@solidjs/router";
import { For, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { StatusChip } from "../components/StatusChip";

export default function IngressesPanel() {
  const { snap } = useClusterSession();
  const hello = () => snap().hello;

  const ingresses = () => {
    const h = hello();
    if (!h) return [];
    return [
      {
        name: "hello",
        ns: "default",
        host: "hello.unkube.local",
        backend: "svc/hello:80",
        className: "unkube-stub",
        previewUrl: h.previewUrl || "http://127.0.0.1:80/",
        ok: Boolean(h.ingressStubOk || h.httpOk),
      },
    ];
  };

  return (
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>Ingresses</h1>
        <p class="lead">
          Stub ingress objects map to the preview gateway. Open the hello host
          without leaving this document.
        </p>
      </header>

      <Show
        when={ingresses().length}
        fallback={
          <div class="resource-empty">
            No ingresses yet — Boot CP for the hello stub Ingress.
          </div>
        }
      >
        <div class="list-head">
          <span>Ingress</span>
          <span>Class</span>
          <span>Host / backend</span>
          <span></span>
        </div>
        <div class="resource-list">
          <For each={ingresses()}>
            {(ing) => (
              <div class="resource-row">
                <div>
                  <div class="name">
                    {ing.ns}/{ing.name}
                  </div>
                  <div class="sub">{ing.className}</div>
                </div>
                <div>
                  <StatusChip
                    label={ing.ok ? "stub ok" : "pending"}
                    state={ing.ok ? "Ready" : "Pending"}
                  />
                </div>
                <div class="meta">
                  {ing.host}
                  <br />
                  <span class="sub">{ing.backend}</span>
                </div>
                <div class="actions">
                  <A
                    class="preview-link"
                    href={`/preview?url=${encodeURIComponent(ing.previewUrl)}`}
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
