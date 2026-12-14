import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.join(root, "artifacts");

/** Serve `artifacts/` at `/artifacts/*` (KubeSolo binary for browser CP). */
function artifactsPlugin() {
  return {
    name: "unkube-artifacts-static",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] || "";
        if (!url.startsWith("/artifacts/")) return next();
        const rel = decodeURIComponent(url.slice("/artifacts/".length));
        if (!rel || rel.includes("..")) {
          res.statusCode = 400;
          res.end("bad path");
          return;
        }
        const file = path.join(artifactsDir, rel);
        if (!file.startsWith(artifactsDir)) {
          res.statusCode = 400;
          res.end("bad path");
          return;
        }
        fs.stat(file, (err, st) => {
          if (err || !st.isFile()) {
            res.statusCode = 404;
            res.end(
              "artifact missing — run: npm run artifacts:ensure\n",
            );
            return;
          }
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Cache-Control", "no-cache");
          // COEP: same-origin static is fine under require-corp for same origin
          fs.createReadStream(file).pipe(res);
        });
      });
    },
  };
}

export default defineConfig({
  // Keep unkernel.wasm next to the package entry (Vite <8 otherwise breaks it)
  optimizeDeps: { exclude: ["unkernel"] },
  plugins: [artifactsPlugin()],
  server: {
    port: 5177,
    headers: {
      // Needed later for SharedArrayBuffer / multi-cpu fabric
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
