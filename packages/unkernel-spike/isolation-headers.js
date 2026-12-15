/**
 * Cross-origin isolation headers for unkernel + Shape B fabric.
 *
 * Why these values:
 * - unkernel web (`createKernel({ worker: true })`) needs SharedArrayBuffer /
 *   Atomics → `crossOriginIsolated` → COOP `same-origin` + COEP `require-corp`.
 * - Fabric sab-smoke needs the same pair; SharedWorker demux itself uses
 *   MessagePort frames, but dedicated-worker SAB rings still need isolation.
 * - COOP `same-origin` makes `window.open()` look like a blocked popup
 *   (returns `null` or a "closed" proxy) even when the named window opens.
 *   UI must use named targets / openOrFocus's `<a target>` fallback — do not
 *   switch to `same-origin-allow-popups` on compute pages or SAB breaks.
 *
 * Keep `server.headers` and `preview.headers` in sync (dev ≈ prod-shaped).
 */
export const ISOLATION_HEADERS = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  // Explicit allow — some browsers gate isolation APIs on this policy.
  "Permissions-Policy": "cross-origin-isolated=*",
};

/** Alias for fabric-hub / static servers that want CORP on all assets. */
export const ISOLATION_HEADERS_WITH_CORP = {
  ...ISOLATION_HEADERS,
  "Cross-Origin-Resource-Policy": "same-origin",
};
