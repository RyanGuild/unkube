#!/usr/bin/env node
/**
 * Headless Boot of cp.html?autostart=1, wait for HELLO markers, then
 * verify preview Load via BroadcastChannel gateway.
 */
import { chromium } from "playwright";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.UNKUBE_BASE || "http://127.0.0.1:5177";
const OUT =
  process.env.VERIFY_OUT ||
  join(
    dirname(fileURLToPath(import.meta.url)),
    "../../../.tmp/hello-preview-verify.json",
  );
const BOOT_MS = Number(process.env.BOOT_TIMEOUT_MS || 15 * 60_000);

mkdirSync(dirname(OUT), { recursive: true });

const logs = [];
const pageLogs = [];
function note(msg, extra) {
  const line = { t: new Date().toISOString(), msg, ...(extra || {}) };
  logs.push(line);
  console.log(`[verify] ${msg}`, extra ? JSON.stringify(extra) : "");
}

const browser = await chromium.launch({
  headless: true,
  args: [
    "--enable-features=SharedArrayBuffer",
    "--disable-web-security", // not ideal but SAB/COOP already set by Vite
  ],
});

const context = await browser.newContext();
const cp = await context.newPage();
cp.on("console", (m) => {
  const text = m.text();
  pageLogs.push({ src: "cp", type: m.type(), text });
  if (/HELLO_|IMAGE_PRELOAD|CP_READY|K8S_|FABRIC_|error|Error|BootError/.test(text)) {
    console.log(`[cp:${m.type()}] ${text.slice(0, 400)}`);
  }
});
cp.on("pageerror", (e) => {
  pageLogs.push({ src: "cp", type: "pageerror", text: String(e) });
  console.error(`[cp:pageerror] ${e}`);
});

note("goto cp", { url: `${BASE}/cp.html?autostart=1` });
await cp.goto(`${BASE}/cp.html?autostart=1`, { waitUntil: "domcontentloaded", timeout: 60_000 });

const isolated = await cp.evaluate(() => crossOriginIsolated);
note("crossOriginIsolated", { isolated });
if (!isolated) {
  writeFileSync(
    OUT,
    JSON.stringify({ ok: false, reason: "not crossOriginIsolated", logs, pageLogs }, null, 2),
  );
  await browser.close();
  process.exit(2);
}

// Wait until log panel shows Ready / HELLO markers or failure.
const deadline = Date.now() + BOOT_MS;
let markers = {
  ready: false,
  helloHttp: false,
  helloPod: false,
  helloWorld: false,
  preload: false,
  fail: null,
};
while (Date.now() < deadline) {
  const snap = await cp.evaluate(() => {
    const logEl = document.getElementById("term");
    const stateEl = document.getElementById("cpState");
    const lifeCp = document.getElementById("lifeCp");
    const text = (logEl?.innerText || logEl?.textContent || "") + "\n" + (stateEl?.textContent || "");
    return {
      title: document.title,
      state: stateEl?.textContent || "",
      life: lifeCp?.textContent || "",
      text: text.slice(-12000),
    };
  });
  const t = snap.text || "";
  if (/IMAGE_PRELOAD_OK/.test(t)) markers.preload = true;
  if (/HELLO_POD_RUNNING/.test(t)) markers.helloPod = true;
  if (/HELLO_HTTP_OK|HELLO_WORLD_OK|hello=HELLO_WORLD_OK/.test(t)) markers.helloHttp = true;
  if (/HELLO_WORLD_OK|hello=HELLO_WORLD_OK/.test(t)) markers.helloWorld = true;
  if (snap.title === "CP_READY" || /Ready/i.test(snap.state) || /Ready/i.test(snap.life)) {
    markers.ready = true;
  }
  if (snap.title === "CP_FAIL") {
    markers.fail = t.slice(-2000);
    note("boot failed", { state: snap.state, life: snap.life });
    break;
  }
  if (markers.ready && (snap.title === "CP_READY" || /CP_BROWSER_BOOT_OK|CP_PLAY_STOP_OK/.test(t))) {
    note("boot markers", { ...markers, state: snap.state, life: snap.life, title: snap.title });
    break;
  }
  await cp.waitForTimeout(5000);
}

const finalLog = await cp.evaluate(() => {
  const logEl = document.getElementById("term");
  const stateEl = document.getElementById("cpState");
  return {
    state: stateEl?.textContent || "",
    log: (logEl?.innerText || "").slice(-15000),
  };
});
note("final cp state", { state: finalLog.state });

const preview = await context.newPage();
preview.on("console", (m) => {
  const text = m.text();
  pageLogs.push({ src: "preview", type: m.type(), text });
  if (/HELLO_|PREVIEW_|fabric|error|Error/.test(text)) {
    console.log(`[preview:${m.type()}] ${text.slice(0, 400)}`);
  }
});

note("goto preview");
await preview.goto(`${BASE}/preview.html`, { waitUntil: "domcontentloaded", timeout: 60_000 });
await preview.waitForTimeout(1500);

// Ensure CP re-announces to preview BC
await cp.evaluate(() => {
  try {
    const bc = new BroadcastChannel("unkube-preview");
    bc.postMessage({ type: "preview-hello-ping", ts: Date.now() });
  } catch {
    /* ignore */
  }
});
await preview.waitForTimeout(500);

let loadResult = null;
try {
  loadResult = await preview.evaluate(async () => {
    const btn = document.getElementById("loadBtn");
    if (!btn) return { ok: false, error: "no loadBtn" };
    btn.click();
    // Wait for title or chip
    const start = Date.now();
    while (Date.now() - start < 25_000) {
      if (document.title === "HELLO_PREVIEW_OK") {
        const chip = document.getElementById("helloChip")?.textContent || "";
        const raw = document.getElementById("raw")?.textContent || "";
        const frame = document.getElementById("frame");
        const srcdoc = frame?.srcdoc || "";
        return {
          ok: true,
          chip,
          bytes: srcdoc.length,
          snippet: (srcdoc || raw).slice(0, 200),
        };
      }
      const raw = document.getElementById("raw");
      if (raw?.classList.contains("show") && /PREVIEW_FETCH_FAIL|timeout|fail/i.test(raw.textContent || "")) {
        return { ok: false, error: raw.textContent.slice(0, 500) };
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return {
      ok: false,
      error: "timeout",
      title: document.title,
      chip: document.getElementById("helloChip")?.textContent,
      raw: document.getElementById("raw")?.textContent?.slice(0, 400),
    };
  });
} catch (e) {
  loadResult = { ok: false, error: String(e) };
}

note("load result", loadResult);

const result = {
  ok: Boolean(loadResult?.ok && (markers.helloHttp || markers.helloWorld || markers.ready)),
  markers,
  loadResult,
  state: finalLog.state,
  logTail: finalLog.log.slice(-4000),
  base: BASE,
  urls: {
    cp: `${BASE}/cp.html`,
    preview: `${BASE}/preview.html`,
    hello: `${BASE}/hello.html`,
  },
  at: new Date().toISOString(),
};

writeFileSync(OUT, JSON.stringify({ ...result, logs, pageLogs: pageLogs.slice(-200) }, null, 2));
console.log("VERIFY_OUT", OUT);
console.log("VERIFY_SUMMARY", JSON.stringify({ ok: result.ok, markers, load: loadResult }, null, 2));

await browser.close();
process.exit(result.ok ? 0 : 1);
