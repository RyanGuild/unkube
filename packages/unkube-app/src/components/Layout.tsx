import { A, useLocation } from "@solidjs/router";
import { createEffect, For, on } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { LogsTray } from "./LogsTray";
import { StatusChip } from "./StatusChip";

const NAV = [
  {
    label: "Overview",
    items: [{ href: "/", end: true as boolean | undefined, title: "Cluster", hint: "Play / Stop" }],
  },
  {
    label: "Workloads",
    items: [
      { href: "/nodes", title: "Nodes", hint: "Dedicated Workers" },
      { href: "/pods", title: "Pods", hint: "Guest workloads" },
    ],
  },
  {
    label: "Networking",
    items: [
      { href: "/services", title: "Services", hint: "NodePorts" },
      { href: "/ingresses", title: "Ingresses", hint: "Preview hosts" },
    ],
  },
  {
    label: "Runtime",
    items: [
      { href: "/cp", title: "Control plane", hint: "KubeSolo console" },
      { href: "/preview", title: "Preview", hint: "Hello gateway" },
    ],
  },
] as const;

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

  const pathActive = (href: string, end?: boolean) => {
    const p = loc.pathname;
    if (end) return p === "/" || p === "/cluster";
    if (href === "/nodes") return p === "/nodes" || p.startsWith("/nodes/");
    return p === href || p.startsWith(`${href}/`);
  };

  const flatNav = () =>
    NAV.flatMap((section) =>
      section.items.map((item) => ({
        href: item.href,
        title: item.title,
        end: "end" in item ? Boolean(item.end) : false,
      })),
    );

  return (
    <div class="shell">
      <div class="shell-glow" aria-hidden="true" />
      <aside class="sidebar">
        <div class="sidebar-brand">
          <A href="/" class="brand" end>
            <span class="brand-mark" aria-hidden="true" />
            <span class="brand-text">
              un<span>kube</span>
            </span>
          </A>
          <p class="brand-tag">Browser cluster · soft-nav</p>
        </div>

        <nav class="side-nav" aria-label="Main">
          <For each={[...NAV]}>
            {(section) => (
              <div class="nav-section">
                <p class="nav-label">{section.label}</p>
                <For each={[...section.items]}>
                  {(item) => {
                    const end = "end" in item ? Boolean(item.end) : false;
                    return (
                      <A
                        href={item.href}
                        end={end || undefined}
                        class="nav-link"
                        classList={{ active: pathActive(item.href, end) }}
                      >
                        <span class="nav-title">{item.title}</span>
                        <span class="nav-hint">{item.hint}</span>
                      </A>
                    );
                  }}
                </For>
              </div>
            )}
          </For>
        </nav>

        <div class="sidebar-meta">
          <StatusChip
            label={supportLabel()}
            state={snap().support?.ok ? "ok" : "err"}
          />
          <StatusChip label={`CP ${snap().cpState}`} state={snap().cpState} />
          <span class="chip" title="Session survives soft-nav">
            nav#{snap().navGeneration}
          </span>
        </div>
      </aside>

      <div class="shell-main">
        <main class="main-pane" id="main">
          <nav class="mobile-nav" aria-label="Mobile">
            <For each={flatNav()}>
              {(item) => (
                <A
                  href={item.href}
                  end={item.end || undefined}
                  classList={{ active: pathActive(item.href, item.end) }}
                >
                  {item.title}
                </A>
              )}
            </For>
          </nav>
          {props.children}
        </main>
        <LogsTray />
      </div>
    </div>
  );
}
