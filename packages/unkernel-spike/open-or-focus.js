/**
 * Open a URL in a named browsing context, or focus it if already open.
 * Do not pass noopener features — compute-unit tabs need Window refs + opener.
 *
 * @param {string} url
 * @param {string} name stable window name (e.g. unkube-cp, unkube-node-worker-1)
 * @param {Map<string, Window>} [cache]
 * @returns {Window | null}
 */
const defaultCache = new Map();

export function openOrFocus(url, name, cache = defaultCache) {
  let w = cache.get(name);
  if (w && !w.closed) {
    try {
      w.focus();
    } catch {
      /* ignore */
    }
    return w;
  }
  w = window.open(url, name);
  if (w) cache.set(name, w);
  return w;
}

/** Stable names shared across spike + docs mockup. */
export const WindowNames = {
  cp: "unkube-cp",
  shell: "unkube-shell",
  auto: "unkube-auto",
  preview: "unkube-preview",
  node: (name) => `unkube-node-${name}`,
};
