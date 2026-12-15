/**
 * Visual proof: dark parent + nginx HTML in blob iframe.
 * Without prepare → light text invisible; with prepare → dark text on white.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(
  new URL("../../unkernel-spike/package.json", import.meta.url),
);
const { chromium } = require("playwright");

const outDir =
  "/Users/ryanguild/Library/Application Support/Cursor/AgentStores/cursor_agent_stores/bc-df595925-6579-4a54-a01f-14b67c3314c4/files/media";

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

function preparePreviewHtml(html) {
  let doc = html.trim();
  doc = doc.replace(/color-scheme\s*:\s*light\s+dark/gi, "color-scheme: light");
  const inject = `<meta name="color-scheme" content="only light" /><style data-unkube-preview>
html { color-scheme: only light !important; background: #ffffff !important; }
body { color: #222222 !important; background: #ffffff !important; }
a { color: #0066cc !important; }
</style>`;
  return doc.replace(/<\/head>/i, `${inject}</head>`);
}

function harness(innerHtml) {
  const b64 = Buffer.from(innerHtml, "utf8").toString("base64");
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  :root { color-scheme: dark; }
  body { background: #0c1210; color: #d7e4dc; font-family: sans-serif; margin: 1rem; }
  iframe { width: 720px; height: 320px; border: 1px solid #2a3d34; background: #fff; color-scheme: light; }
</style>
</head>
<body>
  <h1>preview harness</h1>
  <iframe id="f" sandbox="allow-same-origin"></iframe>
  <script>
    const bin = Uint8Array.from(atob("${b64}"), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bin], { type: "text/html;charset=utf-8" }));
    document.getElementById("f").src = url;
  </script>
</body>
</html>`;
}

mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  channel: "chrome",
  args: ["--force-color-profile=srgb"],
});
const context = await browser.newContext({
  colorScheme: "dark",
  viewport: { width: 900, height: 500 },
});

async function shot(label, html) {
  const page = await context.newPage();
  await page.setContent(harness(html), { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  const frame = page.frameLocator("#f");
  const color = await frame.locator("h1").evaluate((el) => getComputedStyle(el).color);
  const bg = await frame.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor);
  const path = join(outDir, `preview-${label}.png`);
  await page.locator("iframe").screenshot({ path });
  await page.close();
  return { label, color, bg, path };
}

const broken = await shot("broken-dark-scheme", nginx);
const fixed = await shot("fixed-light-forced", preparePreviewHtml(nginx));

writeFileSync(
  join(outDir, "preview-color-scheme-proof.json"),
  JSON.stringify({ broken, fixed }, null, 2),
);

console.log(JSON.stringify({ broken, fixed }, null, 2));

// Fixed must be dark text (rgb low) on white-ish bg
const parseRgb = (s) => {
  const m = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
const fc = parseRgb(fixed.color);
if (!fc || fc[0] > 80 || fc[1] > 80 || fc[2] > 80) {
  console.error("PREVIEW_VISUAL_FAIL fixed text not dark enough", fixed.color);
  process.exit(1);
}
console.log("PREVIEW_VISUAL_OK");
await browser.close();
