import { createEffect, For, on, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";
import { useLogsUi } from "./LogsUiContext";

function parsePodStream(id: string): { namespace: string; name: string } | null {
  if (!id.startsWith("pod:")) return null;
  const rest = id.slice(4);
  if (!rest) return null;
  if (rest.includes("/")) {
    const [namespace, name] = rest.split("/");
    return { namespace, name };
  }
  return { namespace: "default", name: rest };
}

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
    if (id === "cp") return snap().cpLog || [];
    const pod = parsePodStream(id);
    if (pod) {
      const key = `${pod.namespace}/${pod.name}`;
      return snap().podLogs?.[key] || [];
    }
    return snap().nodeLogs?.[id] || [];
  };

  createEffect(
    on(
      () => [logsUi.open(), logsUi.stream(), logsUi.focusToken()] as const,
      ([open, stream]) => {
        if (!open) return;
        const pod = parsePodStream(stream);
        if (!pod) return;
        void session.fetchPodLogs(pod).catch(() => {
          /* status lines already written into podLogs */
        });
      },
    ),
  );

  createEffect(
    on(
      () => lines().length,
      () => {
        if (el && logsUi.open()) el.scrollTop = el.scrollHeight;
      },
    ),
  );

  createEffect(
    on(
      () => logsUi.focusToken(),
      () => {
        if (!logsUi.open()) return;
        root?.classList.remove("logs-tray-focus");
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
        <Show when={parsePodStream(logsUi.stream())}>
          <button
            type="button"
            class="logs-tray-toggle"
            onClick={() => {
              const pod = parsePodStream(logsUi.stream());
              if (pod) void session.fetchPodLogs(pod).catch(() => {});
            }}
          >
            Refresh
          </button>
        </Show>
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
              const cls = /ERR|fail|error|EMPTY|MISS/i.test(line)
                ? "err"
                : /_OK|Ready|ARMED|POD_LOGS_OK/i.test(line)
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
