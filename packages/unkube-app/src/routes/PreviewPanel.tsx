import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Navigate, useSearchParams } from "@solidjs/router";
import { useClusterSession } from "../session/ClusterSessionContext";
import {
  extractPreviewBody,
  preparePreviewHtml,
} from "../lib/prepare-preview-html.js";

export default function PreviewPanel() {
  const { session, snap } = useClusterSession();
  const [params] = useSearchParams();
  const [html, setHtml] = createSignal("");
  const [frameUrl, setFrameUrl] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const defaultUrl = () =>
    (typeof params.url === "string" && params.url) ||
    snap().hello?.previewUrl ||
    "http://127.0.0.1:80/";

  createEffect(() => {
    const doc = html();
    if (!doc) {
      setFrameUrl("");
      return;
    }
    const url = URL.createObjectURL(
      new Blob([preparePreviewHtml(doc)], { type: "text/html;charset=utf-8" }),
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
      const next = extractPreviewBody(result);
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
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <header class="page-head">
        <h1>Preview</h1>
        <p class="lead">
          Hello / NodePort through the in-process ClusterSession gateway. Forced
          light color-scheme so nginx body text stays visible inside the dark
          SPA.
        </p>
      </header>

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
            <em>No body yet — Load after CP Ready / PREVIEW_GATEWAY_ARMED.</em>
          </div>
        }
      >
        <iframe
          class="preview-iframe"
          title="hello preview"
          sandbox="allow-same-origin"
          style={{ "color-scheme": "light" }}
          src={frameUrl()}
        />
      </Show>
    </Show>
  );
}
