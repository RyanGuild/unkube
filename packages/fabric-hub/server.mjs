#!/usr/bin/env node
/**
 * Dev server: static files + COOP/COEP + WS fabric relay (M3 fallback).
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { FrameDecoder, encodeFrame } from "./src/frame.js";
import { parseDestIp } from "./src/ipv4.js";
import { ISOLATION_HEADERS_WITH_CORP } from "../unkernel-spike/isolation-headers.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const PORT = Number(process.env.PORT || 5178);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
};

/** Same policy as Vite spike — see packages/unkernel-spike/isolation-headers.js */
const ISOLATION = ISOLATION_HEADERS_WITH_CORP;

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...ISOLATION, ...headers });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) {
    send(res, 403, "forbidden");
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      send(res, 404, `not found: ${rel}`);
      return;
    }
    const ext = path.extname(file);
    send(res, 200, data, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
  });
});

/** @type {Map<import('ws').WebSocket, { tabId: string, lanIp: string, decoder: FrameDecoder }>} */
const wsClients = new Map();

const wss = new WebSocketServer({ server, path: "/fabric-ws" });

wss.on("connection", (ws) => {
  const meta = { tabId: null, lanIp: null, decoder: new FrameDecoder() };
  wsClients.set(ws, meta);

  ws.on("message", (data, isBinary) => {
    if (!isBinary) {
      try {
        const msg = JSON.parse(String(data));
        if (msg.type === "hello") {
          meta.tabId = msg.tabId;
          meta.lanIp = msg.lanIp;
          ws.send(JSON.stringify({ type: "ready", path: "ws" }));
        }
      } catch {
        /* ignore */
      }
      return;
    }
    const frames = meta.decoder.push(data);
    for (const pkt of frames) {
      const dest = parseDestIp(pkt);
      if (!dest) continue;
      for (const [peer, pmeta] of wsClients) {
        if (peer === ws) continue;
        if (pmeta.lanIp === dest && peer.readyState === 1) {
          peer.send(encodeFrame(pkt));
        }
      }
    }
  });

  ws.on("close", () => wsClients.delete(ws));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`fabric-hub http://127.0.0.1:${PORT}/ (COOP/COEP + /fabric-ws)`);
});
