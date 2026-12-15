import { createEffect, createSignal, For, on, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

type StreamKey = "cp" | string;

export function LogsTray() {
  const { session, snap } = useClusterSession();
  const [open, setOpen] = createSignal(true);
  const [stream, setStream] = createSignal<StreamKey>("cp");
  let el: HTMLPreElement | undefined;

  const streams = () => {
    const keys: { id: StreamKey; label: string }[] = [
      { id: "cp", label: "cp" },
    ];
    for (const name of session.DEFAULT_NODES) {
      keys.push({ id: name, label: name });
    }
    // Pod stream is mirrored from CP guest output for hello until kubelet logs land.
    keys.push({ id: "pod:hello", label: "pod/hello" });
    return keys;
  };

  const lines = () => {
    const id = stream();
    if (id === "cp" || id === "pod:hello") return snap().cpLog || [];
    return snap().nodeLogs?.[id] || [];
  };

  createEffect(
    on(
      () => lines().length,
      () => {
        if (el && open()) el.scrollTop = el.scrollHeight;
      },
    ),
  );

  return (
    <aside class={`logs-tray ${open() ? "open" : "closed"}`} aria-label="Logs">
      <header class="logs-tray-bar">
        <div class="logs-tray-tabs" role="tablist">
          <For each={streams()}>
            {(s) => (
              <button
                type="button"
                role="tab"
                aria-selected={stream() === s.id}
                class={stream() === s.id ? "active" : undefined}
                onClick={() => {
                  setStream(s.id);
                  setOpen(true);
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
          aria-expanded={open()}
          onClick={() => setOpen((v) => !v)}
        >
          {open() ? "Collapse" : "Logs"}
        </button>
      </header>
      <Show when={open()}>
        <pre class="logs-tray-body" ref={el}>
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
