/**
 * preparePreviewHtml forces light scheme so dark SPA color-scheme
 * cannot wash out nginx body text.
 */
import assert from "node:assert/strict";

function preparePreviewHtml(html) {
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

const nginx = `<!DOCTYPE html>
<html>
<head>
<title>Welcome to nginx!</title>
<style>
    html { color-scheme: light dark; }
    body { width: 35em; margin: 0 auto;
        font-family: Tahoma, Verdana, Arial, sans-serif; }
</style>
</head>
<body>
<h1>Welcome to nginx!</h1>
<p>If you see this page, the nginx web server is successfully installed and
working. Further configuration is required.</p>

<p>For online documentation and support please refer to
<a href="http://nginx.org/">nginx.org</a>.<br/>
Commercial support is available at
<a href="http://nginx.com/">nginx.com</a>.</p>

<p><em>Thank you for using nginx.</em></p>
</body>
</html>`;

const out = preparePreviewHtml(nginx);
assert.match(out, /color-scheme: only light/);
assert.match(out, /color: #222222/);
assert.doesNotMatch(out, /color-scheme:\s*light dark/);
assert.match(out, /Welcome to nginx!/);

const raw = `PREVIEW_BODY_BEGIN\r\n${nginx}\r\nPREVIEW_BODY_END\r\nPREVIEW_FETCH_OK\r\n`;
const m = raw.match(/PREVIEW_BODY_BEGIN\r?\n([\s\S]*?)\r?\nPREVIEW_BODY_END/);
assert.ok(m?.[1]?.includes("<style>"));
assert.ok(m[1].includes("Welcome to nginx!"));

console.log("PREVIEW_COLOR_SCHEME_OK");
