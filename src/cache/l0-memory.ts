/** Cache local do isolate. O orçamento usa o tamanho do JSON UTF-8, não o heap do V8. */
interface CacheEntry {
  value: unknown;
  storedAt: number;
  expiresAt: number;
  bytes: number;
}

const store = new Map<string, CacheEntry>();
export const MAX_L0_ENTRIES = 500;
export const MAX_L0_ITEM_BYTES = 256 * 1024;
export const MAX_L0_BYTES = 32 * 1024 * 1024;
const encoder = new TextEncoder();
let used = 0;

function remove(key: string): void {
  const entry = store.get(key);
  if (entry) {
    used -= entry.bytes;
    store.delete(key);
  }
}

export function l0Get<T>(key: string, maxSeconds = Infinity): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  const now = Date.now();
  if (now < entry.storedAt || now >= entry.expiresAt) {
    remove(key);
    return undefined;
  }
  // Uma leitura mais exigente pode falhar sem invalidar a entrada para as demais.
  if (now - entry.storedAt >= maxSeconds * 1000) return undefined;
  return entry.value as T;
}

/** Reset the in-memory store. For testing only. */
export function _resetStore(): void {
  store.clear();
  used = 0;
}

export function l0Set<T>(
  key: string, value: T, ttlSeconds: number, json = JSON.stringify(value), validUntil = Infinity,
): void {
  remove(key);
  // Reutilizar o texto do L1. Mesmo ASCII já excederia o limite neste caso.
  if (json === undefined || json.length > MAX_L0_ITEM_BYTES) return;
  const bytes = encoder.encode(json).byteLength;
  if (bytes > MAX_L0_ITEM_BYTES) return;
  const now = Date.now();
  const expiresAt = Math.min(now + ttlSeconds * 1000, validUntil);
  if (!(expiresAt > now)) return;
  if (store.size >= MAX_L0_ENTRIES || used + bytes > MAX_L0_BYTES) {
    for (const [k, entry] of store) if (entry.expiresAt <= now) remove(k);
    for (const k of store.keys()) {
      if (store.size < MAX_L0_ENTRIES && used + bytes <= MAX_L0_BYTES) break;
      remove(k);
    }
  }
  store.set(key, { value, bytes, storedAt: now, expiresAt });
  used += bytes;
}
