import { createKernel, checkSupport } from "unkernel";

const support = await checkSupport();
console.log("support:", JSON.stringify(support, null, 2));
if (!support.ok) {
  console.error("JSPI/support missing:", support.problems?.join("\n") || support);
  process.exit(1);
}

console.log("booting base shell (no distro)…");
const started = Date.now();
const vm = await createKernel({
  // base busybox shell — no distro download
  cpus: 1,
  memory: 256,
});

vm.onOutput((bytes) => {
  process.stdout.write(bytes);
});

console.log(`createKernel ok in ${Date.now() - started}ms — sending uname`);
vm.write("uname -a; echo BOOT_OK; poweroff\n");

const { code, kind } = await vm.exited;
console.log(`\nexited: code=${code} kind=${kind} total=${Date.now() - started}ms`);
process.exit(code === 0 || kind === "halt" ? 0 : 1);
