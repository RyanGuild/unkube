import { createEffect, For, on, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "./LogsUiContext";

export function LogsTray() {
  const { session, snap } = useClusterSession();
  const logsUi = useLogsUi();
  let el: HTMLPreElement | undefined;
  let root: HTMLElement | undefined;

  const streams = () => {
    const keys: { id: string; label: string }[] = [
      { id: "cp", label: "cp" },
    ];
    for (const name of session.DEFAULT_NODES) {
      keys.push({ id: name, label: name });
    }
    keys.push({ id: "pod:hello", label: "pod/hello" });
    return keys;
  };

  const lines = () => {
    const id = logsUi.stream();
    if (id === "cp" || id === "pod:hello") return snap().cpLog || [];
    return snap().nodeLogs?.[id] || [];
  };

  createEffect(
    on(
      () => lines().length,
      () => {
        if (el && logsUi.open()) el.scrollTop = el.scrollHeight;
      },
    ),
  );

  // Draw focus when Open logs is clicked from a node row.
  createEffect(
    on(
      () => logsUi.focusToken(),
      () => {
        if (!logsUi.open()) return;
        root?.classList.remove("logs-tray-focus");
        // reflow so the animation can replay
        void root?.offsetWidth;
        root?.classList.add("logs-tray-focus");
        el?.focus({ preventScroll: false });
        if (el) el.scrollTop = el.scrollHeight;
      },
    ),
  );

  return (
    <aside
      class={`logs-tray ${logsUi.open() ? "open" : "closed"}`}
      aria-label="Logs"
      ref={root}
    >
      <header class="logs-tray-bar">
        <div class="logs-tray-tabs" role="tablist">
          <For each={streams()}>
            {(s) => (
              <button
                type="button"
                role="tab"
                aria-selected={logsUi.stream() === s.id}
                class={logsUi.stream() === s.id ? "active" : undefined}
                onClick={() => {
                  logsUi.setStream(s.id);
                  logsUi.setOpen(true);
                }}
              >
                {s.label}
              </button>
            )}
          </For>
        </div>
        <button
          type="button"
          class="logs-tray-toggle"
          aria-expanded={logsUi.open()}
          onClick={() => logsUi.setOpen(!logsUi.open())}
        >
          {logsUi.open() ? "Collapse" : "Logs"}
        </button>
      </header>
      <Show when={logsUi.open()}>
        <pre class="logs-tray-body" ref={el} tabindex="-1">
          <For each={lines()} fallback={<span class="dim">No output yet</span>}>
            {(line) => {
              const cls = /ERR|fail|error/i.test(line)
                ? "err"
                : /_OK|Ready|ARMED/i.test(line)
                  ? "ok"
                  : "dim";
              return (
                <>
                  <span class={cls}>{line}</span>
                  {"\n"}
                </>
              );
            }}
          </For>
        </pre>
      </Show>
    </aside>
  );
}
