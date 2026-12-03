import { describe, expect, it, vi } from "vitest";
import quotesJson from "../../__fixtures__/cmc-quotes.json";
import poolsBJson from "../../__fixtures__/cmc-dex-pools-b.json";
import {
  createMemorySnapshotStore,
  snapshotKey,
  type RecordedResponse,
  type SnapshotStore,
} from "../../snapshots";
import type { FetchLike } from "../../types";
import { createCmcClient } from "../client";

const SAMPLE_KEY = "fake-cmc-key-0000";
const PATH = "/v5/real-world-assets/quotes/latest";
const PARAMS = { rwa_id: "2,3" };
const KEY = snapshotKey(PATH, PARAMS);
const FIXED_NOW = new Date("2026-12-04T10:00:00.000Z");

const quotes: RecordedResponse = quotesJson;
const poolsB: RecordedResponse = poolsBJson;

const okBody = JSON.stringify({ data: { hello: "world" }, status: { error_code: 0 } });
const restrictedBody = JSON.stringify({ status: { error_code: 1006, error_message: "plan" } });

/** Builds a fetch fake that answers with a fixed status and body. */
function fakeFetch(status: number, body: string) {
  return vi.fn<FetchLike>(async () => ({ status, text: async () => body }));
}

/** Builds a snapshot store that counts reads. */
function spyStore(entries: Record<string, RecordedResponse>): SnapshotStore & { reads: string[] } {
  const inner = createMemorySnapshotStore(entries);
  const reads: string[] = [];
  return {
    reads,
    async read(key: string) {
      reads.push(key);
      return inner.read(key);
    },
  };
}

describe("createCmcClient", () => {
  it("snapshot mode never calls fetch and returns the recorded response", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "snapshot",
      fetchImpl,
      snapshots: createMemorySnapshotStore({ [KEY]: quotes }),
    });
    const result = await client.get(PATH, PARAMS);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: true,
      dataMode: "RECORDED_SNAPSHOT",
      fetchedAt: quotes.meta.fetchedAt,
      httpStatus: 200,
    });
  });

  it("snapshot mode without a snapshot returns no_snapshot", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "snapshot",
      fetchImpl,
      snapshots: createMemorySnapshotStore({}),
    });
    const result = await client.get(PATH, PARAMS);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, reason: "no_snapshot" });
  });

  it("live mode returns LIVE data stamped with now and never reads snapshots", async () => {
    const snapshots = spyStore({ [KEY]: quotes });
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl: fakeFetch(200, okBody),
      snapshots,
      now: () => FIXED_NOW,
    });
    const result = await client.get(PATH, PARAMS);
    expect(result).toEqual({
      ok: true,
      data: { data: { hello: "world" }, status: { error_code: 0 } },
      dataMode: "LIVE",
      fetchedAt: "2026-12-04T10:00:00.000Z",
      httpStatus: 200,
    });
    expect(snapshots.reads).toEqual([]);
  });

  it("live mode does not fall back to a snapshot on plan_restricted", async () => {
    const snapshots = spyStore({ [KEY]: quotes });
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl: fakeFetch(403, restrictedBody),
      snapshots,
    });
    const result = await client.get(PATH, PARAMS);
    expect(result).toMatchObject({ ok: false, reason: "plan_restricted", httpStatus: 403 });
    expect(snapshots.reads).toEqual([]);
  });

  it("auto mode falls back to the snapshot on plan_restricted", async () => {
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "auto",
      fetchImpl: fakeFetch(403, restrictedBody),
      snapshots: createMemorySnapshotStore({ [KEY]: quotes }),
    });
    const result = await client.get(PATH, PARAMS);
    expect(result).toMatchObject({ ok: true, dataMode: "RECORDED_SNAPSHOT" });
  });

  it("auto mode returns no_snapshot when plan_restricted and no snapshot exists", async () => {
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "auto",
      fetchImpl: fakeFetch(403, restrictedBody),
      snapshots: createMemorySnapshotStore({}),
    });
    expect(await client.get(PATH, PARAMS)).toMatchObject({ ok: false, reason: "no_snapshot" });
  });

  it("auto mode does not fall back on rate limits or other errors", async () => {
    const snapshots = spyStore({ [KEY]: quotes });
    const limited = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "auto",
      fetchImpl: fakeFetch(429, "{}"),
      snapshots,
    });
    expect(await limited.get(PATH, PARAMS)).toMatchObject({ ok: false, reason: "rate_limited" });
    const broken = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "auto",
      fetchImpl: fakeFetch(500, "oops"),
      snapshots,
    });
    expect(await broken.get(PATH, PARAMS)).toMatchObject({ ok: false, reason: "error", httpStatus: 500 });
    expect(snapshots.reads).toEqual([]);
  });

  it("auto mode with a null key uses the snapshot and never calls fetch", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: null,
      mode: "auto",
      fetchImpl,
      snapshots: createMemorySnapshotStore({ [KEY]: quotes }),
    });
    const result = await client.get(PATH, PARAMS);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true, dataMode: "RECORDED_SNAPSHOT" });
  });

  it("live mode with a null key returns not_configured and never calls fetch", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: null,
      mode: "live",
      fetchImpl,
      snapshots: createMemorySnapshotStore({ [KEY]: quotes }),
    });
    const result = await client.get(PATH, PARAMS);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, reason: "not_configured" });
  });

  it("treats a snapshot with status 500 as missing", async () => {
    const key = snapshotKey("/v1/dex/token/pools", { platform: "solana", address: "Xs1" });
    const client = createCmcClient({
      apiKey: null,
      mode: "snapshot",
      fetchImpl: fakeFetch(200, okBody),
      snapshots: createMemorySnapshotStore({ [key]: poolsB }),
    });
    const result = await client.get("/v1/dex/token/pools", { platform: "solana", address: "Xs1" });
    expect(result).toMatchObject({ ok: false, reason: "no_snapshot" });
  });

  it("treats a status 200 snapshot whose body is not ok as missing", async () => {
    const bad: RecordedResponse = { meta: { ...quotes.meta, status: 200 }, body: restrictedBody };
    const client = createCmcClient({
      apiKey: null,
      mode: "snapshot",
      fetchImpl: fakeFetch(200, okBody),
      snapshots: createMemorySnapshotStore({ [KEY]: bad }),
    });
    expect(await client.get(PATH, PARAMS)).toMatchObject({ ok: false, reason: "no_snapshot" });
  });

  it("turns a fetch exception into an error naming the path only", async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => {
      throw new Error(`connect failed for https://pro-api.coinmarketcap.com${PATH}?rwa_id=2,3 key ${SAMPLE_KEY}`);
    });
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl,
      snapshots: createMemorySnapshotStore({}),
    });
    const result = await client.get(PATH, PARAMS);
    expect(result).toMatchObject({ ok: false, reason: "error", httpStatus: null });
    if (result.ok) throw new Error("expected failure");
    expect(result.message).toContain(PATH);
    expect(result.message).not.toContain("?");
    expect(result.message).not.toContain("https://");
  });

  it("never puts the API key in any returned message", async () => {
    const cases: Array<[number, string]> = [
      [403, restrictedBody],
      [429, "{}"],
      [500, `server echoed ${SAMPLE_KEY}`],
      [200, "not json"],
    ];
    for (const [status, body] of cases) {
      const client = createCmcClient({
        apiKey: SAMPLE_KEY,
        mode: "live",
        fetchImpl: fakeFetch(status, body),
        snapshots: createMemorySnapshotStore({}),
      });
      const result = await client.get(PATH, PARAMS);
      expect(JSON.stringify(result)).not.toContain(SAMPLE_KEY);
    }
    const throwing = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl: async () => {
        throw new Error(SAMPLE_KEY);
      },
      snapshots: createMemorySnapshotStore({}),
    });
    expect(JSON.stringify(await throwing.get(PATH, PARAMS))).not.toContain(SAMPLE_KEY);
  });

  it("sends the key as a header only", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl,
      snapshots: createMemorySnapshotStore({}),
    });
    await client.get(PATH, PARAMS);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://pro-api.coinmarketcap.com/v5/real-world-assets/quotes/latest?rwa_id=2%2C3");
    expect(url).not.toContain(SAMPLE_KEY);
    expect(init?.headers?.["X-CMC_PRO_API_KEY"]).toBe(SAMPLE_KEY);
    expect(init?.headers?.["Accept"]).toBe("application/json");
  });

  it("uses a custom base URL", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    const client = createCmcClient({
      apiKey: SAMPLE_KEY,
      mode: "live",
      fetchImpl,
      snapshots: createMemorySnapshotStore({}),
      baseUrl: "https://example.test",
    });
    await client.get("/x", {});
    expect(fetchImpl.mock.calls[0]?.[0]).toBe("https://example.test/x");
  });
});
