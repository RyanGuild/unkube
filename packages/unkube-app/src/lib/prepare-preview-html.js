/**
 * Dark SPA sets `color-scheme: dark`. Nginx's default page uses
 * `html { color-scheme: light dark; }`, so a blob/srcdoc iframe inherits
 * dark UA colors (near-white text) on a light paper canvas — heading/body
 * invisible; only blue links show. Force light scheme + explicit ink/paper.
 */
export function preparePreviewHtml(html) {
  let doc = String(html || "").trim();
  if (!doc) return doc;
  if (!/<!DOCTYPE/i.test(doc) && !/<html[\s>]/i.test(doc)) {
    doc = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>${doc}</body></html>`;
  }

  doc = doc.replace(/color-scheme\s*:\s*light\s+dark/gi, "color-scheme: light");

  const inject = `<meta name="color-scheme" content="only light" /><style data-unkube-preview>
html { color-scheme: only light !important; background: #ffffff !important; }
body { color: #222222 !important; background: #ffffff !important; }
a { color: #0066cc !important; }
h1, h2, h3, p, li, em, strong { color: #222222 !important; }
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

/** Prefer extracted HTML body; tolerate CRLF markers from guest curl. */
export function extractPreviewBody(result) {
  let next = result?.body || "";
  if (!next && /<html|<body|Welcome to nginx/i.test(result?.raw || "")) {
    const m = String(result.raw).match(
      /PREVIEW_BODY_BEGIN\r?\n([\s\S]*?)\r?\nPREVIEW_BODY_END/,
    );
    next = m ? m[1] : "";
  }
  return next;
}
