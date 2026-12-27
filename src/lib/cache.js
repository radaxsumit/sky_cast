// Tiny in-memory TTL cache so saved-city cards and repeat searches don't hammer the free API tier.
// Holds at most `maxEntries`; the oldest entry makes room for a new one.
export function createCache(ttlMs = 600_000, now = Date.now, maxEntries = 50) {
  const store = new Map();
  return {
    get(key) {
      const hit = store.get(key);
      if (!hit) return undefined;
      if (now() - hit.at > ttlMs) {
        store.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key, value) {
      store.delete(key); // re-adding moves it to the newest position
      store.set(key, { value, at: now() });
      if (store.size > maxEntries) store.delete(store.keys().next().value);
    },
  };
}
