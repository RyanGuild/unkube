import { createEffect, createSignal, onCleanup, Show } from "solid-js";
import { useClusterSession } from "../session/ClusterSessionContext";

/**
 * Dark SPA sets `color-scheme: dark`. Nginx's default page uses
 * `html { color-scheme: light dark; }`, so the iframe picks dark UA colors
 * (near-white text) on a light iframe chrome — heading/body invisible;
 * only blue links show. Force light scheme + explicit ink/paper colors.
 */
function preparePreviewHtml(html: string): string {
  let doc = html.trim();
  if (!doc) return doc;
  if (!/<!DOCTYPE/i.test(doc) && !/<html[\s>]/i.test(doc)) {
    doc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${doc}</body></html>`;
  }

  doc = doc.replace(/color-scheme\s*:\s*light\s+dark/gi, "color-scheme: light");

  const inject = `<meta name="color-scheme" content="only light" /><style data-unkube-preview>
html { color-scheme: only light !important; background: #ffffff !important; }
body { color: #222222 !important; background: #ffffff !important; }
a { color: #0066cc !important; }
</style>`;

  if (/<\/head>/i.test(doc)) {
    doc = doc.replace(/<\/head>/i, `${inject}</head>`);
  } else if (/<head[^>]*>/i.test(doc)) {
    doc = doc.replace(/<head[^>]*>/i, (m) => `${m}${inject}`);
  } else if (/<html[^>]*>/i.test(doc)) {
    doc = doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${inject}</head>`);
  } else {
    doc = `<!DOCTYPE html><html><head>${inject}</head><body>${doc}</body></html>`;
  }
  return doc;
}

export default function PreviewPanel() {
  const { session, snap } = useClusterSession();
  const [html, setHtml] = createSignal("");
  const [frameUrl, setFrameUrl] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  const defaultUrl = () =>
    snap().hello?.previewUrl || "http://127.0.0.1:80/";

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
      // Prefer extracted body; only use raw if it looks like HTML (avoid marker soup).
      let next = result.body || "";
      if (!next && /<html|<body|Welcome to nginx/i.test(result.raw || "")) {
        const m = String(result.raw).match(
          /PREVIEW_BODY_BEGIN\r?\n([\s\S]*?)\r?\nPREVIEW_BODY_END/,
        );
        next = m ? m[1] : "";
      }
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
          // Prefer light for nested doc (complements injected color-scheme).
          style={{ "color-scheme": "light" }}
          src={frameUrl()}
        />
      </Show>
    </>
  );
}
