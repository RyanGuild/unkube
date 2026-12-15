import { A, useLocation } from "@solidjs/router";
import { createEffect, For, on, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { LogsTray } from "./LogsTray";
import { TopBar } from "./TopBar";

const RESOURCE_NAV = [
  {
    label: "Workloads",
    items: [
      { href: "/", end: true as boolean | undefined, title: "Overview" },
      { href: "/nodes", title: "Nodes" },
      { href: "/pods", title: "Pods" },
    ],
  },
  {
    label: "Networking",
    items: [
      { href: "/services", title: "Services" },
      { href: "/ingresses", title: "Ingresses" },
    ],
  },
  {
    label: "Runtime",
    items: [
      { href: "/cp", title: "Control plane" },
      { href: "/preview", title: "Preview" },
    ],
  },
] as const;

export function Layout(props: { children: any }) {
  const { session, snap } = useClusterSession();
  const loc = useLocation();

  createEffect(
    on(
      () => loc.pathname,
      () => {
        session.bumpNav();
      },
    ),
  );

  const hasCluster = () => Boolean(snap().activeClusterId);
  const onCreateRoute = () => loc.pathname.startsWith("/clusters");

  const pathActive = (href: string, end?: boolean) => {
    const p = loc.pathname;
    if (end) return p === "/" || p === "/cluster";
    if (href === "/nodes") return p === "/nodes" || p.startsWith("/nodes/");
    return p === href || p.startsWith(`${href}/`);
  };

  const flatNav = () =>
    RESOURCE_NAV.flatMap((section) =>
      section.items.map((item) => ({
        href: item.href,
        title: item.title,
        end: "end" in item ? Boolean(item.end) : false,
      })),
    );

  return (
    <div class="shell">
      <div class="shell-glow" aria-hidden="true" />
      <TopBar />
      <div class="shell-body">
        <Show when={hasCluster() && !onCreateRoute()}>
          <aside class="sidebar">
            <p class="sidebar-cluster">
              <span class="sidebar-cluster-name">
                {snap().activeCluster?.name}
              </span>
              <span class="sidebar-cluster-flavor">
                {snap().activeCluster?.flavor}
              </span>
            </p>
            <nav class="side-nav" aria-label="Cluster resources">
              <For each={[...RESOURCE_NAV]}>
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
                            classList={{
                              active: pathActive(item.href, end),
                            }}
                          >
                            <span class="nav-title">{item.title}</span>
                          </A>
                        );
                      }}
                    </For>
                  </div>
                )}
              </For>
            </nav>
          </aside>
        </Show>

        <div class="shell-main">
          <main class="main-pane" id="main">
            <Show when={hasCluster() && !onCreateRoute()}>
              <nav class="mobile-nav" aria-label="Mobile">
                <For each={flatNav()}>
                  {(item) => (
                    <A
                      href={item.href}
                      end={item.end || undefined}
                      classList={{
                        active: pathActive(item.href, item.end),
                      }}
                    >
                      {item.title}
                    </A>
                  )}
                </For>
              </nav>
            </Show>
            {props.children}
          </main>
          <Show when={hasCluster()}>
            <LogsTray />
          </Show>
        </div>
      </div>
    </div>
  );
}
