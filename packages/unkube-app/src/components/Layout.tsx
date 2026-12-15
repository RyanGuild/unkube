import { A, useLocation } from "@solidjs/router";
import { createEffect, on } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

function chipClass(state: string) {
  if (state === "Ready") return "chip ok";
  if (state === "Booting" || state === "Stopping" || state === "Joining")
    return "chip warn";
  if (state === "Absent") return "chip";
  return "chip err";
}

export function Layout(props: { children: any }) {
  const { session, snap } = useClusterSession();
  const loc = useLocation();

  // Soft-nav must not dispose kernels — only bump a counter that survives views.
  createEffect(
    on(
      () => loc.pathname,
      () => {
        session.bumpNav();
      },
    ),
  );

  const supportLabel = () => {
    const s = snap().support;
    if (!s) return "support…";
    return s.ok ? "JSPI ok" : "JSPI missing";
  };

  return (
    <div class="app">
      <header class="top">
        <A href="/" class="brand" end>
          un<span>kube</span>
        </A>
        <nav class="nav">
          <A href="/" end activeClass="active">
            Cluster
          </A>
          <A href="/cp" activeClass="active">
            CP
          </A>
          <A href="/nodes/worker-1" activeClass="active">
            worker-1
          </A>
          <A href="/preview" activeClass="active">
            Preview
          </A>
        </nav>
        <div class="meta">
          <span class={snap().support?.ok ? "chip ok" : "chip err"}>
            {supportLabel()}
          </span>
          <span class={chipClass(snap().cpState)}>CP {snap().cpState}</span>
          <span class="chip" title="Session survives soft-nav">
            nav#{snap().navGeneration}
          </span>
        </div>
      </header>
      <main class="main">{props.children}</main>
    </div>
  );
}
