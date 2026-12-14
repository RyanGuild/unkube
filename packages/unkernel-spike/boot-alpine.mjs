import { createKernel, checkSupport, fetchDistro } from "unkernel";

const support = await checkSupport();
if (!support.ok) {
  console.error(support.problems?.join("\n"));
  process.exit(1);
}

console.log("fetching alpine distro (cached after first time)…");
const t0 = Date.now();
const distro = await fetchDistro("alpine");
console.log(`distro ready in ${Date.now() - t0}ms →`, distro);

console.log("booting alpine…");
const t1 = Date.now();
const vm = await createKernel({
  distro,
  cpus: 2, // SMP — needed later for kubelet/cgroup
  memory: 512,
});

vm.onOutput((bytes) => process.stdout.write(bytes));

console.log(`createKernel ok in ${Date.now() - t1}ms`);
// Wait for shell-ish prompt then run commands
await new Promise((r) => setTimeout(r, 1500));
vm.write("uname -a; cat /etc/os-release | head -3; echo ALPINE_BOOT_OK; poweroff\n");

const { code, kind } = await vm.exited;
console.log(`\nexited: code=${code} kind=${kind} total=${Date.now() - t0}ms`);
process.exit(kind === "halt" || code === 0 ? 0 : 1);
