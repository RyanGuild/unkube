import { defineConfig } from "vite";

export default defineConfig({
  // Keep unkernel.wasm next to the package entry (Vite <8 otherwise breaks it)
  optimizeDeps: { exclude: ["unkernel"] },
  server: {
    port: 5177,
    headers: {
      // Needed later for SharedArrayBuffer / multi-cpu fabric
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
