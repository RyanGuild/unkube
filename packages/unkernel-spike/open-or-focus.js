/**
 * Open a URL in a named browsing context, or focus it if already open.
 *
 * Under COOP `same-origin` (required for SharedArrayBuffer / unkernel),
 * `window.open()` often returns `null` or a closed-looking proxy even when
 * the named window opens. Prefer a synchronous named `<a target>` click as
 * the reliable open/focus path; keep `window.open` for a live Window ref
 * when the BCG allows it. Never pass noopener features.
 *
 * @param {string} url
 * @param {string} name stable window name (e.g. unkube-cp, unkube-node-worker-1)
 * @param {Map<string, Window>} [cache]
 * @returns {{ win: Window | null, opened: boolean }}
 */
const defaultCache = new Map();

function isLiveWindow(w) {
  return Boolean(w) && w !== window && !w.closed;
}

function openViaNamedAnchor(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.target = name;
  // Hint opener retention when COOP permits (same-origin + same-origin).
  a.rel = "opener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function openOrFocus(url, name, cache = defaultCache) {
  let w = cache.get(name);
  if (isLiveWindow(w)) {
    try {
      w.focus();
    } catch {
      /* ignore */
    }
    return { win: w, opened: true };
  }

  // User-gesture window.open first (may yield a usable ref).
  w = window.open(url, name);
  if (isLiveWindow(w)) {
    cache.set(name, w);
    return { win: w, opened: true };
  }

  // COOP-safe path: named target navigation opens or focuses without
  // looking "popup blocked".
  openViaNamedAnchor(url, name);

  // Second open attempt — sometimes yields a ref once the named context exists.
  w = window.open(url, name);
  if (isLiveWindow(w)) {
    cache.set(name, w);
    return { win: w, opened: true };
  }
  if (w) cache.set(name, w);

  // Named navigation ran; treat as opened even without a scriptable ref.
  return { win: isLiveWindow(w) ? w : null, opened: true };
}

/** Stable names shared across spike + docs mockup. */
export const WindowNames = {
  cp: "unkube-cp",
  shell: "unkube-shell",
  auto: "unkube-auto",
  preview: "unkube-preview",
  node: (name) => `unkube-node-${name}`,
  workersChannel: "unkube-workers",
};
