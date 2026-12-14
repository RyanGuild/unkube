/**
 * Node entry: Alpine + Portainer KubeSolo under unkernel.
 *
 * Default: one-shot spike (poweroff after /version) — preserves APISERVER_SPIKE_OK.
 * Stay-up: APISERVER_STAY_UP=1 keeps the guest alive (CP_STAY_UP_OK); Ctrl+C / SIGTERM stops.
 *
 * See cp/manifest.json for pins; cp/create-cp-guest.mjs for the library API.
 */
import { createCpGuest } from "./cp/create-cp-guest.mjs";

const stayUp =
  process.env.APISERVER_STAY_UP === "1" ||
  process.env.APISERVER_STAY_UP === "true";

async function main() {
  const handle = await createCpGuest({
    stayUp,
    memoryMiB: Number(process.env.APISERVER_MEM || 1536),
    readyTimeoutMs: Number(process.env.APISERVER_READY_MS || 10 * 60 * 1000),
    kubeconfigOut: process.env.APISERVER_KUBECONFIG_OUT || undefined,
    dataDiskPath: process.env.APISERVER_DATA_DISK || undefined,
  });

  if (!stayUp) {
    console.log("APISERVER_SPIKE_OK");
    process.exit(0);
  }

  const shutdown = async (sig) => {
    console.log(`[apiserver] ${sig} — stopping CP`);
    await handle.stop(sig);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  console.log("[apiserver] stay-up mode — CP Ready; SIGINT/SIGTERM to stop");
  // Keep the process alive while the guest runs.
  await handle.vm.exited;
  await handle.stop("guest-exit");
}

main().catch(async (err) => {
  console.error("[apiserver] FAILED:", err);
  process.exit(1);
});
