import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { Navigate, useSearchParams } from "@solidjs/router";
import { useClusterSession } from "../session/ClusterSessionContext";
import {
  extractPreviewBody,
  preparePreviewHtml,
} from "../lib/prepare-preview-html.js";

export default function PreviewPanel() {
  const { session, snap } = useClusterSession();
  const [params, setParams] = useSearchParams();
  const [html, setHtml] = createSignal("");
  const [frameUrl, setFrameUrl] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  const initialUrl = () =>
    (typeof params.url === "string" && params.url) ||
    snap().hello?.previewUrl ||
    "http://127.0.0.1:80/";

  const [url, setUrl] = createSignal(initialUrl());

  // Deep links from Services / Ingresses (`?url=`) update the field.
  createEffect(() => {
    const q = params.url;
    if (typeof q === "string" && q && q !== url()) setUrl(q);
  });

  createEffect(() => {
    const doc = html();
    if (!doc) {
      setFrameUrl("");
      return;
    }
    const blobUrl = URL.createObjectURL(
      new Blob([preparePreviewHtml(doc)], { type: "text/html;charset=utf-8" }),
    );
    setFrameUrl(blobUrl);
    onCleanup(() => {
      URL.revokeObjectURL(blobUrl);
    });
  });

  async function load(e?: Event) {
    e?.preventDefault();
    const target = url().trim();
    if (!target) {
      setError("Enter a URL");
      return;
    }
    setBusy(true);
    setError("");
    setParams({ url: target });
    try {
      const result = await session.previewFetch(target);
      const next = extractPreviewBody(result);
      setHtml(next);
      if (!result.ok && !next) {
        setError(result.statusLine || "fetch failed");
      } else if (!next) {
        setError("empty body");
      }
    } catch (err: any) {
      setHtml("");
      setError(String(err?.message || err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Show
      when={snap().activeCluster}
      fallback={<Navigate href="/clusters/new" />}
    >
      <form class="preview-bar" onSubmit={(e) => void load(e)}>
        <input
          class="preview-url"
          type="url"
          name="url"
          value={url()}
          placeholder="http://127.0.0.1:30080/"
          spellcheck={false}
          autocomplete="off"
          onInput={(e) => setUrl(e.currentTarget.value)}
        />
        <button type="submit" class="primary" disabled={busy()}>
          {busy() ? "Loading…" : "Load"}
        </button>
      </form>

      <Show when={error()}>
        <p class="preview-error">{error()}</p>
      </Show>

      <Show
        when={frameUrl()}
        fallback={<div class="preview-frame preview-frame-empty" />}
      >
        <iframe
          class="preview-iframe"
          title="preview"
          sandbox="allow-same-origin"
          style={{ "color-scheme": "light" }}
          src={frameUrl()}
        />
      </Show>
    </Show>
  );
}
