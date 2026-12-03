import { describe, expect, it, vi } from "vitest";
import type { FetchLike } from "../../providers/types";
import { createCachingFetch } from "../cachingFetch";

const URL_A = "https://example.test/a?x=1";

/** Builds an inner fetch fake that answers with a fixed status and body. */
function innerFake(status = 200, body = "{}") {
  return vi.fn<FetchLike>(async () => ({ status, text: async () => body }));
}

describe("createCachingFetch", () => {
  it("serves a second call within the TTL from the cache", async () => {
    let t = 1_000;
    const inner = innerFake(200, "payload");
    const cache = createCachingFetch(inner, { ttlMsFor: () => 5_000, now: () => t });
    const first = await cache.fetch(URL_A);
    t += 4_999;
    const second = await cache.fetch(URL_A);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(second.status).toBe(200);
    expect(await first.text()).toBe("payload");
    expect(await second.text()).toBe("payload");
  });

  it("refetches after the TTL has expired", async () => {
    let t = 1_000;
    const inner = innerFake();
    const cache = createCachingFetch(inner, { ttlMsFor: () => 5_000, now: () => t });
    await cache.fetch(URL_A);
    t += 5_000;
    await cache.fetch(URL_A);
    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("does not cache non-200 responses", async () => {
    const inner = innerFake(429, "slow down");
    const cache = createCachingFetch(inner, { ttlMsFor: () => 5_000, now: () => 1 });
    const first = await cache.fetch(URL_A);
    await cache.fetch(URL_A);
    expect(first.status).toBe(429);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(cache.cachedAt(URL_A)).toBeNull();
  });

  it("never caches when the TTL is 0", async () => {
    const inner = innerFake();
    const cache = createCachingFetch(inner, { ttlMsFor: () => 0, now: () => 1 });
    await cache.fetch(URL_A);
    await cache.fetch(URL_A);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(cache.cachedAt(URL_A)).toBeNull();
  });

  it("shares one inner call between concurrent identical requests", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner = vi.fn<FetchLike>(async () => {
      await gate;
      return { status: 200, text: async () => "shared" };
    });
    const cache = createCachingFetch(inner, { ttlMsFor: () => 5_000, now: () => 1 });
    const p1 = cache.fetch(URL_A);
    const p2 = cache.fetch(URL_A);
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(await r1.text()).toBe("shared");
    expect(await r2.text()).toBe("shared");
  });

  it("reports the storage time through cachedAt", async () => {
    let t = 42_000;
    const cache = createCachingFetch(innerFake(), { ttlMsFor: () => 5_000, now: () => t });
    expect(cache.cachedAt(URL_A)).toBeNull();
    await cache.fetch(URL_A);
    t += 1_000;
    expect(cache.cachedAt(URL_A)).toBe(42_000);
    cache.clear();
    expect(cache.cachedAt(URL_A)).toBeNull();
  });

  it("does not use headers as part of the cache key", async () => {
    const inner = innerFake();
    const cache = createCachingFetch(inner, { ttlMsFor: () => 5_000, now: () => 1 });
    await cache.fetch(URL_A, { headers: { "X-Test-Header": "fake-key-one" } });
    await cache.fetch(URL_A, { headers: { "X-Test-Header": "fake-key-two" } });
    expect(inner).toHaveBeenCalledTimes(1);
  });
});
