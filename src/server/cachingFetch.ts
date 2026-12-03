import type { FetchLike } from "../providers/types";

export type CachingFetchOptions = {
  /** Time to live in milliseconds for a URL; 0 disables caching for it. */
  ttlMsFor(url: string): number;
  now?: () => number;
};

export type CachingFetch = {
  fetch: FetchLike;
  /** Epoch milliseconds when the fresh cache entry for the URL was stored, or null when there is none. */
  cachedAt(url: string): number | null;
  clear(): void;
};

type Stored = { status: number; body: string; storedAt: number };

/**
 * Wraps a fetch with an in-memory TTL cache. The key is the URL only: headers carry API keys
 * and are never part of a key, a log or an error. Only HTTP 200 responses are cached.
 */
export function createCachingFetch(inner: FetchLike, opts: CachingFetchOptions): CachingFetch {
  const now = opts.now ?? ((): number => Date.now());
  const entries = new Map<string, Stored>();
  const inflight = new Map<string, Promise<Stored>>();

  /** Returns the entry when it is still within its TTL. */
  function fresh(url: string): Stored | null {
    const entry = entries.get(url);
    if (entry === undefined) return null;
    const ttl = opts.ttlMsFor(url);
    if (ttl > 0 && now() - entry.storedAt < ttl) return entry;
    entries.delete(url);
    return null;
  }

  /** Builds a response object with its own body, so callers never share a consumed stream. */
  function toResponse(stored: Stored): { status: number; text(): Promise<string> } {
    return { status: stored.status, text: async () => stored.body };
  }

  const cachingFetch: FetchLike = async (url, init) => {
    const ttl = opts.ttlMsFor(url);
    if (ttl <= 0) return inner(url, init);

    const hit = fresh(url);
    if (hit !== null) return toResponse(hit);

    let pending = inflight.get(url);
    if (pending === undefined) {
      pending = (async (): Promise<Stored> => {
        // Yield once so the in-flight entry is registered before any synchronous failure runs `finally`.
        await null;
        try {
          const res = await inner(url, init);
          const body = await res.text();
          const stored: Stored = { status: res.status, body, storedAt: now() };
          if (res.status === 200) entries.set(url, stored);
          return stored;
        } finally {
          inflight.delete(url);
        }
      })();
      inflight.set(url, pending);
    }
    return toResponse(await pending);
  };

  return {
    fetch: cachingFetch,
    cachedAt: (url) => fresh(url)?.storedAt ?? null,
    clear: () => {
      entries.clear();
    },
  };
}
