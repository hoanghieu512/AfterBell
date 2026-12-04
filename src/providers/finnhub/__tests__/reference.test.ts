import { describe, expect, it, vi } from "vitest";
import aaplJson from "../../__fixtures__/finnhub-aapl.json";
import type { FetchLike } from "../../types";
import { createMemorySnapshotStore, snapshotKey, type RecordedResponse } from "../../snapshots";
import { createFinnhubReferenceProvider } from "../reference";

const SAMPLE_KEY = "fake-finnhub-key-0000";
const NOW = new Date("2026-12-03T16:00:00.000Z");

/** Builds a fetch fake that answers with a fixed status and body. */
function fakeFetch(status: number, body: string) {
  return vi.fn<FetchLike>(async () => ({ status, text: async () => body }));
}

describe("createFinnhubReferenceProvider", () => {
  const expectedIso = new Date(1796312829 * 1000).toISOString();

  it("maps the recorded AAPL quote as LIVE_TRADFI in the regular session", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(aaplJson.meta.status, aaplJson.body),
      now: () => NOW,
    });
    const snap = await provider.getReferencePrice("AAPL", { phase: "REGULAR" });
    expect(snap).toEqual({
      priceUsd: 345,
      priceType: "LIVE_TRADFI",
      source: "Finnhub",
      sourceTimestamp: expectedIso,
      fetchedAt: "2026-12-03T16:00:00.000Z",
      dataMode: "LIVE",
    });
  });

  it("maps the same quote as LAST_OFFICIAL_CLOSE after hours", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(200, aaplJson.body),
    });
    const snap = await provider.getReferencePrice("AAPL", { phase: "AFTER_HOURS" });
    expect(snap.priceType).toBe("LAST_OFFICIAL_CLOSE");
    expect(snap.priceUsd).toBe(345);
    expect(snap.sourceTimestamp).toBe(expectedIso);
  });

  it("returns UNAVAILABLE when c and t are 0", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(200, JSON.stringify({ c: 0, t: 0 })),
    });
    const snap = await provider.getReferencePrice("AAPL", { phase: "REGULAR" });
    expect(snap.priceType).toBe("UNAVAILABLE");
    expect(snap.priceUsd).toBeNull();
    expect(snap.sourceTimestamp).toBeNull();
  });

  it("returns UNAVAILABLE when only t is 0", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(200, JSON.stringify({ c: 10, t: 0 })),
    });
    expect((await provider.getReferencePrice("AAPL", { phase: "REGULAR" })).priceType).toBe("UNAVAILABLE");
  });

  it("returns UNAVAILABLE on HTTP 429", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(429, aaplJson.body),
    });
    const snap = await provider.getReferencePrice("AAPL", { phase: "REGULAR" });
    expect(snap.priceType).toBe("UNAVAILABLE");
    expect(snap.priceUsd).toBeNull();
  });

  it("returns UNAVAILABLE for an unparseable body", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: fakeFetch(200, "<html>"),
    });
    expect((await provider.getReferencePrice("AAPL", { phase: "REGULAR" })).priceType).toBe("UNAVAILABLE");
  });

  it("returns UNAVAILABLE when fetch throws", async () => {
    const provider = createFinnhubReferenceProvider({
      apiKey: SAMPLE_KEY,
      fetchImpl: async () => {
        throw new Error("network down");
      },
    });
    expect((await provider.getReferencePrice("AAPL", { phase: "REGULAR" })).priceType).toBe("UNAVAILABLE");
  });

  it("returns UNAVAILABLE without calling fetch when the key is missing", async () => {
    const fetchImpl = fakeFetch(200, aaplJson.body);
    const provider = createFinnhubReferenceProvider({ apiKey: null, fetchImpl });
    const snap = await provider.getReferencePrice("AAPL", { phase: "REGULAR" });
    expect(snap.priceType).toBe("UNAVAILABLE");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  describe("getRecordedReferencePrice", () => {
    const key = snapshotKey("/api/v1/quote", { symbol: "AAPL" });
    const recordedAt = "2026-12-03T16:21:35Z";
    const storeWith = (entry: RecordedResponse) => createMemorySnapshotStore({ [key]: entry });
    const recorded = (status: number, body: string): RecordedResponse => ({
      meta: { url: "https://finnhub.io/api/v1/quote?symbol=AAPL", status, fetchedAt: recordedAt },
      body,
    });

    it("maps the recorded quote exactly like the live path for the same body and phase", async () => {
      for (const phase of ["REGULAR", "AFTER_HOURS", "PRE_MARKET", "UNKNOWN"] as const) {
        const live = await createFinnhubReferenceProvider({
          apiKey: SAMPLE_KEY,
          fetchImpl: fakeFetch(200, aaplJson.body),
          now: () => new Date(recordedAt),
        }).getReferencePrice("AAPL", { phase });
        const replayed = await createFinnhubReferenceProvider({
          apiKey: null,
          fetchImpl: fakeFetch(500, ""),
          snapshots: storeWith(recorded(200, aaplJson.body)),
        }).getRecordedReferencePrice("AAPL", { phase });
        expect(replayed).toEqual({ ...live, dataMode: "RECORDED_SNAPSHOT", fetchedAt: recordedAt });
        expect(replayed.fetchedAt).toBe(recordedAt);
      }
    });

    it("returns UNAVAILABLE with RECORDED_SNAPSHOT when the file is missing", async () => {
      const provider = createFinnhubReferenceProvider({
        apiKey: null,
        fetchImpl: fakeFetch(500, ""),
        snapshots: createMemorySnapshotStore({}),
        now: () => NOW,
      });
      const snap = await provider.getRecordedReferencePrice("AAPL", { phase: "REGULAR" });
      expect(snap).toMatchObject({
        priceUsd: null,
        priceType: "UNAVAILABLE",
        dataMode: "RECORDED_SNAPSHOT",
        fetchedAt: NOW.toISOString(),
      });
    });

    it("returns UNAVAILABLE with RECORDED_SNAPSHOT when no store is configured", async () => {
      const provider = createFinnhubReferenceProvider({ apiKey: null, fetchImpl: fakeFetch(500, ""), now: () => NOW });
      const snap = await provider.getRecordedReferencePrice("AAPL", { phase: "REGULAR" });
      expect(snap).toMatchObject({ priceType: "UNAVAILABLE", dataMode: "RECORDED_SNAPSHOT" });
    });

    it("returns UNAVAILABLE with RECORDED_SNAPSHOT for an invalid body or a non-200 status", async () => {
      for (const entry of [
        recorded(200, "<html>"),
        recorded(200, JSON.stringify({ c: 0, t: 0 })),
        recorded(429, aaplJson.body),
      ]) {
        const provider = createFinnhubReferenceProvider({
          apiKey: null,
          fetchImpl: fakeFetch(500, ""),
          snapshots: storeWith(entry),
          now: () => NOW,
        });
        const snap = await provider.getRecordedReferencePrice("AAPL", { phase: "REGULAR" });
        expect(snap).toMatchObject({
          priceUsd: null,
          priceType: "UNAVAILABLE",
          dataMode: "RECORDED_SNAPSHOT",
          fetchedAt: recordedAt,
        });
      }
    });
  });

  it("keeps the token out of the URL and sends it in the header", async () => {
    const fetchImpl = fakeFetch(200, aaplJson.body);
    const provider = createFinnhubReferenceProvider({ apiKey: SAMPLE_KEY, fetchImpl });
    await provider.getReferencePrice("AAPL", { phase: "REGULAR" });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toBe("https://finnhub.io/api/v1/quote?symbol=AAPL");
    expect(url).not.toMatch(/token/i);
    expect(url).not.toContain(SAMPLE_KEY);
    expect(init?.headers?.["X-Finnhub-Token"]).toBe(SAMPLE_KEY);
  });
});
