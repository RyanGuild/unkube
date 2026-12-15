import { checkSupport } from "unkernel/web";
import { createCpGuestWeb } from "./cp/create-cp-guest-web.js";
import { createLifecycle, CpState, NodeState } from "./cp/lifecycle.mjs";
import { openOrFocus, WindowNames } from "./open-or-focus.js";

const term = document.getElementById("term");
const supportEl = document.getElementById("support");
const cpStateEl = document.getElementById("cpState");
const lifeCpEl = document.getElementById("lifeCp");
const lifeWorkerEl = document.getElementById("lifeWorker");
const bootBtn = document.getElementById("bootCp");
const stopBtn = document.getElementById("stopCp");
const playBtn = document.getElementById("playWorker");
const stopWorkerBtn = document.getElementById("stopWorker");

const WORKER = "worker-1";
const params = new URLSearchParams(location.search);
const autostart = params.get("autostart") === "1";

/** @type {Awaited<ReturnType<typeof createCpGuestWeb>> | null} */
let handle = null;
/** @type {Window | null} */
let workerWin = null;
const workerBc = new BroadcastChannel(WindowNames.workersChannel);

const life = createLifecycle({
  onChange() {
    paintLife();
  },
});

function paintLife() {
  const snap = life.snapshot();
  lifeCpEl.textContent = snap.cp;
  lifeWorkerEl.textContent = snap.nodes[WORKER] || NodeState.Absent;
  cpStateEl.textContent = `CP: ${snap.cp}`;
  cpStateEl.classList.toggle("ok", snap.cp === CpState.Ready);
  cpStateEl.classList.toggle("warn", snap.cp === CpState.Booting || snap.cp === CpState.Stopping);
  bootBtn.disabled = snap.cp === CpState.Booting || snap.cp === CpState.Ready;
  stopBtn.disabled = snap.cp === CpState.Absent || snap.cp === CpState.Stopping;
  playBtn.disabled = snap.cp !== CpState.Ready;
  const ws = snap.nodes[WORKER] || NodeState.Absent;
  stopWorkerBtn.disabled =
    ws === NodeState.Absent || ws === NodeState.Stopping || snap.cp !== CpState.Ready;
}

function log(html) {
  term.insertAdjacentHTML("beforeend", html);
  term.scrollTop = term.scrollHeight;
}

function appendText(text) {
  const span = document.createElement("span");
  span.textContent = text;
  term.appendChild(span);
  term.scrollTop = term.scrollHeight;
}

const support = await checkSupport();
if (support.ok) {
  supportEl.textContent = "JSPI ok";
  supportEl.classList.add("ok");
} else {
  supportEl.textContent = "JSPI missing";
  supportEl.classList.add("err");
  bootBtn.disabled = true;
  log(`\n<span class="err">${(support.problems || ["unsupported"]).join("<br>")}</span>\n`);
}

paintLife();

async function bootCp() {
  if (handle || life.cp === CpState.Booting || life.cp === CpState.Ready) return;
  term.textContent = "";
  log('<span class="dim">Booting CP guest (Alpine + KubeSolo)…</span>\n');
  bootBtn.disabled = true;
  try {
    handle = await createCpGuestWeb({
      life,
      log: (m) => log(`<span class="dim">${m}</span>\n`),
      onOutput: (bytes) => appendText(new TextDecoder().decode(bytes)),
    });
    const marks = handle.markers || [];
    const cdCls = marks.includes("COREDNS_IN_GUEST_OK") ? "ok" : "err";
    const boxCls = marks.includes("CONTAINER_PROBE_OK") ? "ok" : "dim";
    log(
      `\n<span class="ok">CP_BROWSER_BOOT_OK in ${handle.elapsedMs}ms</span>\n` +
        `<span class="dim">version=${handle.versionBody || "(see probe)"}</span>\n` +
        `<span class="dim">lanIp=${handle.lanIp || "(none)"} fabric=${handle.fabricPath || "(none)"}</span>\n` +
        `<span class="${cdCls}">coredns=${marks.includes("COREDNS_IN_GUEST_OK") ? "COREDNS_IN_GUEST_OK" : "fail/pending"}</span>\n` +
        `<span class="${boxCls}">containers=${marks.includes("CONTAINER_PROBE_OK") ? "ok" : marks.includes("CONTAINER_PROBE_BLOCKED") ? "blocked" : "?"}</span>\n` +
        `<span class="dim">markers=${marks.join(",")}</span>\n`,
    );
    log('<span class="ok">CP_PLAY_STOP_OK</span> <span class="dim">(CP Ready; Stop armed)</span>\n');
    console.log("CP_BROWSER_BOOT_OK", {
      lanIp: handle.lanIp,
      fabricPath: handle.fabricPath,
      markers: handle.markers,
    });
    console.log("CP_PLAY_STOP_OK");
    document.title = "CP_READY";
  } catch (e) {
    life.cpFail(String(e?.message || e));
    handle = null;
    log(`\n<span class="err">${e?.stack || e}</span>\n`);
    document.title = "CP_FAIL";
  }
  paintLife();
}

async function stopCp() {
  // Idempotent Stop
  if (!handle && life.cp === CpState.Absent) return;
  stopBtn.disabled = true;
  log('<span class="dim">Stopping CP…</span>\n');
  try {
    workerBc.postMessage({ type: "unkube-worker-stop", name: WORKER });
    if (workerWin && !workerWin.closed) {
      try {
        workerWin.postMessage({ type: "unkube-worker-stop" }, "*");
      } catch {
        /* COOP may sever postMessage */
      }
    }
    life.stopCluster("infra-stop");
    if (handle) {
      await handle.stop("ui-stop");
      handle = null;
    }
    log('<span class="ok">CP stopped (Absent)</span>\n');
  } catch (e) {
    log(`\n<span class="err">${e}</span>\n`);
  }
  paintLife();
}

function playWorker() {
  try {
    life.nodePlay(WORKER);
  } catch (e) {
    log(`
<span class="err">${e.message}</span>
`);
    return;
  }
  const url = new URL("/worker-stub.html", location.origin);
  url.searchParams.set("name", WORKER);
  const winName = WindowNames.node(WORKER);
  const { win, opened } = openOrFocus(url.toString(), winName);
  workerWin = win;
  if (!opened) {
    log(`
<span class="err">Popup blocked — allow popups for ${url}</span>
`);
    life.nodeStop(WORKER, "popup-blocked");
    life.nodeAbsent(WORKER, "popup-blocked");
    paintLife();
    return;
  }
  life.nodeBooting(WORKER);
  // Interim: shell-only Ready for UX contract (not kubelet join)
  life.nodeReady(WORKER, { interim: true });
  log(
    `<span class="dim">Play ${WORKER} → ${winName} open-or-focus${win ? "" : " (named target; COOP hides Window ref)"} (interim Ready; join deferred)</span>
`,
  );
  paintLife();
}

function stopWorker() {
  workerBc.postMessage({ type: "unkube-worker-stop", name: WORKER });
  if (workerWin && !workerWin.closed) {
    try {
      workerWin.postMessage({ type: "unkube-worker-stop" }, "*");
    } catch {
      /* COOP may sever postMessage */
    }
    try {
      workerWin.close();
    } catch {
      /* ignore */
    }
  }
  workerWin = null;
  life.nodeStop(WORKER);
  life.nodeAbsent(WORKER);
  log(`<span class="dim">Stop ${WORKER} → Absent</span>
`);
  paintLife();
}

bootBtn.addEventListener("click", () => void bootCp());
stopBtn.addEventListener("click", () => void stopCp());
playBtn.addEventListener("click", playWorker);
stopWorkerBtn.addEventListener("click", stopWorker);

function onWorkerClosed(name) {
  if (name !== WORKER) return;
  workerWin = null;
  life.nodeStop(WORKER, "tab-closed");
  life.nodeAbsent(WORKER, "tab-closed");
  paintLife();
  log(`<span class="dim">${WORKER} tab closed → NotReady/Absent</span>\n`);
}

window.addEventListener("message", (ev) => {
  const data = ev.data;
  if (!data || data.type !== "unkube-worker-closed") return;
  onWorkerClosed(data.name);
});

workerBc.addEventListener("message", (ev) => {
  const data = ev.data;
  if (!data || data.type !== "unkube-worker-closed") return;
  onWorkerClosed(data.name);
});

if (autostart && support.ok) {
  log('<span class="dim">autostart=1 — booting CP…</span>\n');
  void bootCp();
}
