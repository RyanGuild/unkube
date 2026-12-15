import { createSignal, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

export default function PreviewPanel() {
  const { session, snap } = useClusterSession();
  const [body, setBody] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const defaultUrl = () =>
    snap().hello?.previewUrl || "http://127.0.0.1:80/";

  async function load() {
    setBusy(true);
    setStatus("fetching via CP guest gateway…");
    try {
      const result = await session.previewFetch(defaultUrl());
      setBody(result.body || result.raw || "");
      setStatus(
        result.ok
          ? `HELLO_PREVIEW_OK via in-process gateway · ${result.statusLine || ""}`
          : `fetch failed · ${result.statusLine || ""}`,
      );
    } catch (e: any) {
      setBody("");
      setStatus(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Preview</h1>
      <p class="lead">
        Hello / NodePort through the in-process ClusterSession gateway (no
        BroadcastChannel tab). Still via CP guest HTTP until FABRIC_GUEST_TCP_OK.
      </p>

      <div class="row">
        <button class="primary" disabled={busy()} onClick={() => void load()}>
          Load
        </button>
        <span class="chip">{snap().cpState}</span>
        <Show when={snap().hello?.httpOk}>
          <span class="chip ok">hello httpOk</span>
        </Show>
      </div>

      <p class="note">{status() || `URL ${defaultUrl()}`}</p>
      <Show
        when={body()}
        fallback={<div class="preview-frame"><em>No body yet</em></div>}
      >
        <iframe
          class="preview-frame"
          title="hello preview"
          sandbox=""
          srcdoc={body()}
          style={{ width: "100%", height: "320px", border: "1px solid var(--line)" }}
        />
      </Show>
    </>
  );
}
