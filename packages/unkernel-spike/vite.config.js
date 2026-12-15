import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { ISOLATION_HEADERS } from "./isolation-headers.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.join(root, "artifacts");
const fabricHubDir = path.resolve(root, "../fabric-hub");

/**
 * Parse a single `bytes=start-end` Range header.
 * @returns {{ start: number, end: number } | null}
 */
function parseBytesRange(header, size) {
  if (!header || !header.startsWith("bytes=")) return null;
  const spec = header.slice("bytes=".length).split(",")[0]?.trim();
  if (!spec) return null;
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m) return null;
  let start;
  let end;
  if (m[1] === "") {
    // suffix: bytes=-N
    const suffix = Number(m[2]);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === "" ? size - 1 : Number(m[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) {
    return null;
  }
  if (start >= size) return null;
  end = Math.min(end, size - 1);
  return { start, end };
}

/** Serve `artifacts/` at `/artifacts/*` with Range (unkernel openDistro needs 206). */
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
          const size = st.size;
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Cache-Control", "no-cache");
          res.setHeader("Accept-Ranges", "bytes");
          // Weak etag so unkernel HttpBase can keep a validator across ranges
          res.setHeader("ETag", `W/"${size}-${Number(st.mtimeMs)}"`);

          if (req.method === "HEAD") {
            res.setHeader("Content-Length", String(size));
            res.statusCode = 200;
            res.end();
            return;
          }

          const range = parseBytesRange(req.headers.range, size);
          if (req.headers.range && !range) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${size}`);
            res.end();
            return;
          }

          if (range) {
            const { start, end } = range;
            const chunk = end - start + 1;
            res.statusCode = 206;
            res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
            res.setHeader("Content-Length", String(chunk));
            fs.createReadStream(file, { start, end }).pipe(res);
            return;
          }

          res.statusCode = 200;
          res.setHeader("Content-Length", String(size));
          // COEP: same-origin static is fine under require-corp for same origin
          fs.createReadStream(file).pipe(res);
        });
      });
    },
  };
}

/**
 * unkernel@0.3 worker boot only seeds RemoteTunnel from Tailscale's
 * tunnelConfig(). Shape B needs the same path for an arbitrary NetTunnel
 * passed as createKernel({ netTunnel }). Patch the two call sites in core.mjs.
 */
function unkernelNetTunnelPlugin() {
  const bootFrom =
    "netTunnel: tailscale?.tunnelConfig(),";
  const bootTo =
    "netTunnel: (typeof opts.netTunnel?.tunnelConfig === \"function\" ? opts.netTunnel.tunnelConfig() : typeof opts.netTunnel?.config === \"function\" ? opts.netTunnel.config() : undefined) ?? tailscale?.tunnelConfig(),";
  const attachFrom =
    "if (tailscale) vm.attachTailscale(tailscale, opts.net.tailscale?.guestAddress !== false);";
  const attachTo =
    "if (opts.netTunnel) vm.attachTailscale(opts.netTunnel, false);\n\telse if (tailscale) vm.attachTailscale(tailscale, opts.net.tailscale?.guestAddress !== false);";

  return {
    name: "unkube-unkernel-netTunnel",
    enforce: "pre",
    transform(code, id) {
      // Vite may append ?v=… / &t=… — match path only.
      const norm = id.replace(/\\/g, "/").split("?")[0];
      if (!norm.includes("/unkernel/") || !norm.endsWith("/core.mjs")) return null;
      if (!code.includes(bootFrom)) {
        this.warn(
          "unkernel netTunnel patch: boot site not found — Shape B worker tunnel may not attach",
        );
        return null;
      }
      let next = code.replace(bootFrom, bootTo);
      if (next.includes(attachFrom)) {
        next = next.replace(attachFrom, attachTo);
      } else {
        this.warn(
          "unkernel netTunnel patch: attachTailscale site not found — downlink may be one-way",
        );
      }
      return { code: next, map: null };
    },
  };
}

export default defineConfig({
  // Keep unkernel.wasm next to the package entry (Vite <8 otherwise breaks it)
  optimizeDeps: { exclude: ["unkernel"] },
  plugins: [unkernelNetTunnelPlugin(), artifactsPlugin()],
  server: {
    // SPA owns 5177 (packages/unkube-app). Shell-only spike uses 5178.
    host: "127.0.0.1",
    port: 5178,
    strictPort: true,
    fs: {
      // SharedWorker + fabric-hub live next to this package
      allow: [root, fabricHubDir, path.resolve(root, "../fabric-rings")],
    },
    // See isolation-headers.js — keep preview in sync (prod-shaped).
    headers: ISOLATION_HEADERS,
    // Isomorphic with Cloudflare: browser always talks same-origin /v2;
    // locally proxy to wrangler, in prod Pages+Worker serve /v2 on the same host.
    proxy: {
      "/v2": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: ISOLATION_HEADERS,
  },
});
