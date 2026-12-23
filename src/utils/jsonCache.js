// Lightweight in-memory + in-flight JSON cache for static scraper outputs.
// Deduplicates concurrent fetches across modules and clears on `euparjan:data-synced`.

const CACHE = new Map();
const IN_FLIGHT = new Map();
const DEFAULT_TTL_MS = 5 * 60 * 1000;

export function clearJsonCache(prefix = '') {
  if (!prefix) {
    CACHE.clear();
    return;
  }
  for (const key of CACHE.keys()) {
    if (key.startsWith(prefix)) CACHE.delete(key);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('euparjan:data-synced', () => clearJsonCache());
}

/**
 * Fetches JSON from `url` (cache-busted only on cache miss/force), sharing
 * one in-flight promise and caching successful responses for `ttlMs`.
 */
export function fetchCachedJson(url, { ttlMs = DEFAULT_TTL_MS, force = false } = {}) {
  const now = Date.now();
  if (!force) {
    const entry = CACHE.get(url);
    if (entry && now - entry.ts < ttlMs) {
      return Promise.resolve(entry.data);
    }
    const existing = IN_FLIGHT.get(url);
    if (existing) return existing;
  }

  const sep = url.includes('?') ? '&' : '?';
  const req = fetch(`${url}${sep}t=${now}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((json) => {
      if (json !== null && json !== undefined) {
        CACHE.set(url, { ts: Date.now(), data: json });
      }
      return json;
    })
    .catch(() => null)
    .finally(() => {
      IN_FLIGHT.delete(url);
    });

  IN_FLIGHT.set(url, req);
  return req;
}
