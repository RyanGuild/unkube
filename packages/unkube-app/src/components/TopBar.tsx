import { A, useNavigate } from "@solidjs/router";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { StatusChip } from "./StatusChip";

export function TopBar() {
  const { session, snap } = useClusterSession();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = createSignal(false);

  createEffect(() => {
    if (!menuOpen()) return;
    const close = () => setMenuOpen(false);
    // Defer so the opening click does not immediately close.
    const t = window.setTimeout(() => {
      document.addEventListener("click", close);
    }, 0);
    onCleanup(() => {
      window.clearTimeout(t);
      document.removeEventListener("click", close);
    });
  });

  const active = () => snap().activeCluster;
  const clusters = () => snap().clusters || [];

  function select(id: string) {
    session.selectCluster(id);
    setMenuOpen(false);
    navigate("/");
  }

  return (
    <header class="topbar">
      <A href="/" class="brand topbar-brand" end>
        <span class="brand-mark" aria-hidden="true" />
        <span class="brand-text">
          un<span>kube</span>
        </span>
      </A>

      <div class="cluster-switch" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          class="cluster-switch-btn"
          aria-expanded={menuOpen()}
          aria-haspopup="listbox"
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span class="cluster-switch-label">Cluster</span>
          <span class="cluster-switch-value">
            {active()
              ? `${active()!.name} · ${active()!.flavor}`
              : "No cluster"}
          </span>
          <span class="cluster-switch-caret" aria-hidden="true">
            ▾
          </span>
        </button>
        <Show when={menuOpen()}>
          <div class="cluster-menu" role="listbox">
            <For
              each={clusters()}
              fallback={
                <p class="cluster-menu-empty">No clusters yet — create one.</p>
              }
            >
              {(c) => (
                <button
                  type="button"
                  role="option"
                  classList={{ active: c.id === snap().activeClusterId }}
                  aria-selected={c.id === snap().activeClusterId}
                  onClick={() => select(c.id)}
                >
                  <span class="name">{c.name}</span>
                  <span class="flavor">{c.flavor}</span>
                </button>
              )}
            </For>
            <A
              href="/clusters/new"
              class="cluster-menu-create"
              onClick={() => setMenuOpen(false)}
            >
              + New cluster
            </A>
          </div>
        </Show>
      </div>

      <A href="/clusters/new" class="topbar-new">
        New cluster
      </A>

      <div class="topbar-meta">
        <StatusChip
          label={
            snap().support?.ok
              ? "JSPI ok"
              : snap().support
                ? "JSPI missing"
                : "support…"
          }
          state={snap().support?.ok ? "ok" : "err"}
        />
        <StatusChip label={`CP ${snap().cpState}`} state={snap().cpState} />
        <span class="chip" title="Session survives soft-nav">
          nav#{snap().navGeneration}
        </span>
      </div>
    </header>
  );
}
