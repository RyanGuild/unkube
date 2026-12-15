import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { ISOLATION_HEADERS } from "./isolation-headers.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.resolve(root, "../unkernel-spike");
const artifactsDir = path.join(spikeRoot, "artifacts");
const fabricHubDir = path.resolve(root, "../fabric-hub");

function parseBytesRange(header, size) {
  if (!header || !header.startsWith("bytes=")) return null;
  const spec = header.slice("bytes=".length).split(",")[0]?.trim();
  if (!spec) return null;
  const m = /^(\d*)-(\d*)$/.exec(spec);
  if (!m) return null;
  let start;
  let end;
  if (m[1] === "") {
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

/** Serve spike `artifacts/` at `/artifacts/*` with Range (unkernel openDistro). */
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
            res.end("artifact missing — run: cd ../unkernel-spike && npm run artifacts:ensure\n");
            return;
          }
          const size = st.size;
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Cache-Control", "no-cache");
          res.setHeader("Accept-Ranges", "bytes");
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
          fs.createReadStream(file).pipe(res);
        });
      });
    },
  };
}

/** Legacy multi-HTML → SPA hash routes (soft cutover). */
function legacyRedirectPlugin() {
  const map = {
    "/cp.html": "/#/cp",
    "/preview.html": "/#/preview",
    "/worker-stub.html": "/#/nodes/worker-1",
  };
  return {
    name: "unkube-legacy-redirect",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split("?")[0] || "";
        const target = map[url];
        if (!target) return next();
        res.statusCode = 302;
        res.setHeader("Location", target);
        res.end();
      });
    },
  };
}

/**
 * unkernel@0.3 worker boot only seeds RemoteTunnel from Tailscale's
 * tunnelConfig(). Shape B needs the same path for an arbitrary NetTunnel.
 */
function unkernelNetTunnelPlugin() {
  const bootFrom = "netTunnel: tailscale?.tunnelConfig(),";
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
  appType: "spa",
  optimizeDeps: { exclude: ["unkernel"] },
  plugins: [
    solid(),
    unkernelNetTunnelPlugin(),
    artifactsPlugin(),
    legacyRedirectPlugin(),
  ],
  resolve: {
    alias: {
      "@spike": path.resolve(spikeRoot),
    },
  },
  server: {
    // Bind IPv4 explicitly — a leftover spike Vite on 127.0.0.1:5177 would
    // otherwise win over SPA on [::1]:5177 when the user opens 127.0.0.1.
    host: "127.0.0.1",
    port: 5177,
    strictPort: true,
    fs: {
      allow: [root, spikeRoot, fabricHubDir, path.resolve(root, "../fabric-rings")],
    },
    headers: ISOLATION_HEADERS,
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
