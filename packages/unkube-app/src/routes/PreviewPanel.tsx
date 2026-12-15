import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

/** Ensure a full HTML document so <style> in <head> applies inside the frame. */
function asFullDocument(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return trimmed;
  if (/<!DOCTYPE/i.test(trimmed) || /<html[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${trimmed}</body></html>`;
}

export default function PreviewPanel() {
  const { session, snap } = useClusterSession();
  const [html, setHtml] = createSignal("");
  const [frameUrl, setFrameUrl] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const defaultUrl = () =>
    snap().hello?.previewUrl || "http://127.0.0.1:80/";

  // Blob URL avoids Solid/srcdoc attribute escaping truncating <style> / markup.
  // Match legacy preview.html: sandbox allow-same-origin (not empty sandbox).
  createEffect(() => {
    const doc = html();
    if (!doc) {
      setFrameUrl("");
      return;
    }
    const url = URL.createObjectURL(
      new Blob([asFullDocument(doc)], { type: "text/html;charset=utf-8" }),
    );
    setFrameUrl(url);
    onCleanup(() => {
      URL.revokeObjectURL(url);
    });
  });

  async function load() {
    setBusy(true);
    setStatus("fetching via CP guest gateway…");
    try {
      const result = await session.previewFetch(defaultUrl());
      const next = result.body || result.raw || "";
      setHtml(next);
      setStatus(
        result.ok
          ? `HELLO_PREVIEW_OK via in-process gateway · ${result.statusLine || ""}`
          : `fetch failed · ${result.statusLine || ""}`,
      );
    } catch (e: any) {
      setHtml("");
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
        when={frameUrl()}
        fallback={
          <div class="preview-frame">
            <em>No body yet</em>
          </div>
        }
      >
        <iframe
          class="preview-iframe"
          title="hello preview"
          sandbox="allow-same-origin"
          src={frameUrl()}
        />
      </Show>
    </>
  );
}
