import { createKernel, checkSupport } from "unkernel/web";

const term = document.getElementById("term");
const supportEl = document.getElementById("support");
const bootBtn = document.getElementById("boot");
const unameBtn = document.getElementById("uname");
const haltBtn = document.getElementById("halt");

let vm = null;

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
  log(`\n<span class="err">${(support.problems || ["unsupported"]).join("<br>")}</span>`);
}

bootBtn.addEventListener("click", async () => {
  bootBtn.disabled = true;
  term.textContent = "";
  log('<span class="dim">booting unkernel base shell…</span>\n');
  const t0 = performance.now();
  try {
    vm = await createKernel({
      cpus: 1,
      memory: 256,
    });
    vm.onOutput((bytes) => {
      appendText(new TextDecoder().decode(bytes));
    });
    log(`<span class="ok">createKernel ok in ${Math.round(performance.now() - t0)}ms</span>\n`);
    unameBtn.disabled = false;
    haltBtn.disabled = false;
  } catch (e) {
    log(`\n<span class="err">${e?.stack || e}</span>\n`);
    bootBtn.disabled = false;
  }
});

unameBtn.addEventListener("click", () => {
  if (!vm) return;
  vm.write("uname -a; echo BOOT_OK\n");
});

haltBtn.addEventListener("click", async () => {
  if (!vm) return;
  haltBtn.disabled = true;
  unameBtn.disabled = true;
  vm.write("poweroff\n");
  try {
    const { code, kind } = await vm.exited;
    log(`\n<span class="dim">exited code=${code} kind=${kind}</span>\n`);
  } catch (e) {
    log(`\n<span class="err">${e}</span>\n`);
  }
  bootBtn.disabled = false;
  vm = null;
});
