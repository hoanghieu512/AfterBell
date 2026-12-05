import { describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "../../lib/env/serverEnv";
import { createCmcClient, type CmcClient } from "../../providers/cmc/client";
import { createFinnhubReferenceProvider } from "../../providers/finnhub/reference";
import { createMemorySnapshotStore, snapshotKey, type RecordedResponse, type SnapshotStore } from "../../providers/snapshots";
import type { FetchLike, ProviderResult } from "../../providers/types";
import quotesFixture from "../../providers/__fixtures__/cmc-quotes.json";
import poolsAFixture from "../../providers/__fixtures__/cmc-dex-pools-a.json";
import aaplFixture from "../../providers/__fixtures__/finnhub-aapl.json";
import nvdaFixture from "../../providers/__fixtures__/finnhub-nvda.json";
import { LISTINGS } from "../../registry";
import { buildAssetReport, buildAssetReports, type AssetReportDeps } from "../assetReports";

const NOW = new Date("2026-12-03T15:47:00.000Z");
const FAKE_CMC_KEY = "fake-cmc-key-0000";
const FAKE_FINNHUB_KEY = "fake-finnhub-key-0000";
const EMPTY_POOLS_BODY = '{"data":[], "status":{"error_code":"0"}}';
const QUOTES_PATH = "/v5/real-world-assets/quotes/latest";
const POOLS_PATH = "/v1/dex/token/pools";
const QUOTES_PARAMS = { rwa_id: "2,3" };

const aaplx = LISTINGS.find((l) => l.id === "AAPLx")!;

const env: ServerEnv = {
  cmcApiKey: FAKE_CMC_KEY,
  jupiterApiKey: null,
  finnhubApiKey: FAKE_FINNHUB_KEY,
  cmcDataMode: "auto",
};

function poolsParams(mint: string): Record<string, string> {
  return { platform: "solana", address: mint };
}

/** Builds a Finnhub provider whose fake fetch serves the recorded quotes by symbol. */
function finnhubFromFixtures(now: Date) {
  const fetchImpl = vi.fn<FetchLike>(async (url) => {
    const body = url.includes("symbol=AAPL") ? aaplFixture.body : nvdaFixture.body;
    return { status: 200, text: async () => body };
  });
  return {
    fetchImpl,
    provider: createFinnhubReferenceProvider({ apiKey: FAKE_FINNHUB_KEY, fetchImpl, now: () => now }),
  };
}

function okResult(fixtureBody: string, fetchedAt: string): ProviderResult<unknown> {
  return { ok: true, data: JSON.parse(fixtureBody), dataMode: "LIVE", fetchedAt, httpStatus: 200 };
}

/** Builds a fake CMC client that answers from the fixtures, optionally failing the quotes call. */
function fakeCmc(opts: { failQuotes?: boolean } = {}) {
  const get = vi.fn(async (path: string, params: Record<string, string>): Promise<ProviderResult<unknown>> => {
    if (path === QUOTES_PATH) {
      if (opts.failQuotes === true) {
        return { ok: false, reason: "rate_limited", httpStatus: 429, message: `CoinMarketCap ${path}: failed` };
      }
      return okResult(quotesFixture.body, quotesFixture.meta.fetchedAt);
    }
    if (params["address"] === aaplx.contractAddress) {
      return okResult(poolsAFixture.body, poolsAFixture.meta.fetchedAt);
    }
    return okResult(EMPTY_POOLS_BODY, "2026-12-03T15:46:52Z");
  });
  const client: CmcClient = { get };
  return { client, get };
}

function depsFor(cmc: CmcClient, now: Date = NOW, extra: Partial<AssetReportDeps> = {}): AssetReportDeps {
  return { now, env, cmc, finnhub: finnhubFromFixtures(now).provider, ...extra };
}

const LATER = new Date("2026-12-06T15:47:00.000Z");
const RECORDED_AT = "2026-12-03T16:21:33Z";
const FINNHUB_RECORDED_AT = "2026-12-03T16:21:35Z";
// The recorded quotes carry an asset-level last_updated; move it to the recording time so the data is fresh then.
const RECORDED_QUOTES_BODY = quotesFixture.body.split("2026-12-03T15:46:13").join("2026-12-03T16:21:20");

/** Builds a memory store with the CMC fixtures and, optionally, Finnhub quotes recorded around 16:21 UTC. */
function replayStore(opts: { withFinnhub?: boolean } = {}): SnapshotStore {
  const at = (body: string, fetchedAt: string): RecordedResponse => ({
    meta: { url: "https://example.test/recorded", status: 200, fetchedAt },
    body,
  });
  const entries: Record<string, RecordedResponse> = {
    [snapshotKey(QUOTES_PATH, QUOTES_PARAMS)]: at(RECORDED_QUOTES_BODY, RECORDED_AT),
  };
  for (const listing of LISTINGS) {
    entries[snapshotKey(POOLS_PATH, poolsParams(listing.contractAddress))] = at(
      listing.id === "AAPLx" ? poolsAFixture.body : EMPTY_POOLS_BODY,
      RECORDED_AT,
    );
  }
  if (opts.withFinnhub !== false) {
    // t is 16:21:30 UTC, a few seconds before the recording time.
    entries[snapshotKey("/api/v1/quote", { symbol: "AAPL" })] = at('{"c":345,"t":1796314890}', FINNHUB_RECORDED_AT);
    entries[snapshotKey("/api/v1/quote", { symbol: "NVDA" })] = at('{"c":148.5,"t":1796314890}', FINNHUB_RECORDED_AT);
  }
  return createMemorySnapshotStore(entries);
}

/** Builds a CMC client in auto mode whose live calls are all rejected with HTTP 403 and error code 1006. */
function restrictedCmc(store: SnapshotStore): CmcClient {
  const fetchImpl = vi.fn<FetchLike>(async () => ({
    status: 403,
    text: async () => '{"status":{"error_code":1006}}',
  }));
  return createCmcClient({ apiKey: FAKE_CMC_KEY, mode: "auto", fetchImpl, snapshots: store });
}

/** Builds a Finnhub provider over the store; its live fetch must not be used in a replay. */
function replayFinnhub(store: SnapshotStore, now: Date) {
  const fetchImpl = vi.fn<FetchLike>(async () => ({ status: 200, text: async () => aaplFixture.body }));
  return {
    fetchImpl,
    provider: createFinnhubReferenceProvider({ apiKey: FAKE_FINNHUB_KEY, fetchImpl, now: () => now, snapshots: store }),
  };
}

describe("buildAssetReports", () => {
  it("returns three rows in registry order", async () => {
    const res = await buildAssetReports(depsFor(fakeCmc().client));
    expect(res.rows.map((r) => r.listing.id)).toEqual(["AAPLx", "NVDAx", "NVDAon"]);
    expect(res.session.phase).toBe("REGULAR");
    expect(res.generatedAt).toBe(NOW.toISOString());
    expect(res.cmcDataMode).toBe("auto");
    expect(res.snapshotNotice).toBeNull();
  });

  it("computes an AAPLx premium on a live TradFi basis", async () => {
    const res = await buildAssetReports(depsFor(fakeCmc().client));
    const report = res.rows[0]!.report;
    expect(report.premiumPct).not.toBeNull();
    expect(report.premiumBasis).toBe("LIVE_TRADFI");
    expect(res.rows[0]!.aggregatePrice.priceType).toBe("TOKENIZED_AGGREGATE");
  });

  it("warns about missing pool liquidity for NVDAon when its pools are empty", async () => {
    const res = await buildAssetReports(depsFor(fakeCmc().client));
    const row = res.rows.find((r) => r.listing.id === "NVDAon")!;
    expect(row.report.pools).toEqual([]);
    const signal = row.report.signals.find((s) => s.message === "no pool liquidity");
    expect(signal?.code).toBe("INSUFFICIENT_DATA");
    expect(signal?.severity).toBe("warning");
  });

  it("makes one quotes call, one pools call per listing and one Finnhub call per symbol", async () => {
    const cmc = fakeCmc();
    const finnhub = finnhubFromFixtures(NOW);
    const res = await buildAssetReports({ now: NOW, env, cmc: cmc.client, finnhub: finnhub.provider });
    expect(cmc.get).toHaveBeenCalledTimes(4);
    expect(finnhub.fetchImpl).toHaveBeenCalledTimes(2);
    expect(res.telemetry).toHaveLength(1 + 3 + 2);
    expect(res.telemetry.map((t) => t.provider)).toEqual([
      "CoinMarketCap",
      "CoinMarketCap",
      "CoinMarketCap",
      "CoinMarketCap",
      "Finnhub",
      "Finnhub",
    ]);
    expect(res.telemetry.every((t) => t.ok)).toBe(true);
    expect(res.telemetry.every((t) => !t.endpoint.includes("?"))).toBe(true);
  });

  it("shows cache age in telemetry when the cache lookup knows the URL", async () => {
    const stored = NOW.getTime() - 12_000;
    const res = await buildAssetReports(depsFor(fakeCmc().client, NOW, { cachedAt: () => stored }));
    expect(res.telemetry[0]!.cacheAgeSeconds).toBe(12);
  });

  it("marks every row INSUFFICIENT_DATA and reports the failure when the quotes call fails", async () => {
    const res = await buildAssetReports(depsFor(fakeCmc({ failQuotes: true }).client));
    expect(res.rows).toHaveLength(3);
    for (const row of res.rows) {
      expect(row.report.riskState).toBe("INSUFFICIENT_DATA");
      expect(row.report.onchainPrice).toMatchObject({
        priceUsd: null,
        priceType: "ONCHAIN_TOKEN_PRICE",
        source: "CoinMarketCap RWA quotes",
        sourceTimestamp: null,
        fetchedAt: NOW.toISOString(),
        dataMode: "LIVE",
      });
    }
    expect(res.telemetry[0]).toMatchObject({ provider: "CoinMarketCap", ok: false, reason: "rate_limited", httpStatus: 429 });
  });

  it("keeps the live path unchanged when nothing is recorded", async () => {
    const res = await buildAssetReports(depsFor(fakeCmc().client));
    expect(res.replay).toBeNull();
    expect(res.evaluatedAt).toBe(res.generatedAt);
    expect(res.evaluatedSession).toEqual(res.session);
    expect(res.snapshotNotice).toBeNull();
  });

  it("replays recorded CMC and Finnhub data as of the capture time three days later", async () => {
    const finnhub = replayFinnhub(replayStore(), LATER);
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc: restrictedCmc(replayStore()),
      finnhub: finnhub.provider,
    });
    expect(res.rows).toHaveLength(3);
    for (const row of res.rows) {
      expect(row.report.signals.some((s) => s.code === "STALE_ONCHAIN_DATA")).toBe(false);
      expect(row.report.premiumPct).not.toBeNull();
    }
    expect(res.generatedAt).toBe(LATER.toISOString());
    expect(res.evaluatedAt).toBe("2026-12-03T16:21:35.000Z");
    expect(res.evaluatedSession.phase).toBe("REGULAR");
    expect(res.replay).toEqual({ capturedAt: "2026-12-03T16:21:35.000Z" });
    const cmcEntries = res.telemetry.filter((t) => t.provider === "CoinMarketCap");
    expect(cmcEntries).toHaveLength(4);
    expect(cmcEntries.every((t) => t.ok && t.dataMode === "RECORDED_SNAPSHOT")).toBe(true);
    const finnhubEntries = res.telemetry.filter((t) => t.provider === "Finnhub");
    expect(finnhubEntries).toHaveLength(2);
    for (const entry of finnhubEntries) {
      expect(entry).toMatchObject({
        ok: true,
        dataMode: "RECORDED_SNAPSHOT",
        cacheAgeSeconds: null,
        fetchedAt: FINNHUB_RECORDED_AT,
      });
    }
    expect(finnhub.fetchImpl).not.toHaveBeenCalled();
    expect(res.snapshotNotice).toBe(
      "Live CMC Startup-tier access ended at submission close (09 Dec 2026 23:59 UTC). Replaying recorded real API responses from CoinMarketCap and Finnhub captured 2026-12-03 16:21 UTC within 2 s; prices, session and signals are evaluated as of the latest recorded response.",
    );
  });

  it("repeats live CMC results through the replay client so the whole response is recorded", async () => {
    const store = replayStore();
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      if (url.includes("quotes/latest")) {
        return { status: 403, text: async () => '{"status":{"error_code":1006}}' };
      }
      const body = url.includes(aaplx.contractAddress) ? poolsAFixture.body : EMPTY_POOLS_BODY;
      return { status: 200, text: async () => body };
    });
    const cmc = createCmcClient({ apiKey: FAKE_CMC_KEY, mode: "auto", fetchImpl, snapshots: store });
    const cmcReplay = createCmcClient({ apiKey: FAKE_CMC_KEY, mode: "snapshot", fetchImpl, snapshots: store });
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc,
      cmcReplay,
      finnhub: replayFinnhub(store, LATER).provider,
    });
    const cmcEntries = res.telemetry.filter((t) => t.provider === "CoinMarketCap");
    expect(cmcEntries).toHaveLength(4);
    expect(cmcEntries.every((t) => t.ok && t.dataMode === "RECORDED_SNAPSHOT")).toBe(true);
    expect(cmcEntries.every((t) => t.fetchedAt === RECORDED_AT)).toBe(true);
    expect(res.replay?.capturedAt).toBe("2026-12-03T16:21:35.000Z");
  });

  it("gives NO_REFERENCE without throwing when the Finnhub recordings are missing", async () => {
    const store = replayStore({ withFinnhub: false });
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc: restrictedCmc(store),
      finnhub: replayFinnhub(store, LATER).provider,
    });
    expect(res.replay).not.toBeNull();
    for (const row of res.rows) {
      expect(row.report.signals.some((s) => s.code === "NO_REFERENCE")).toBe(true);
      expect(row.report.premiumPct).toBeNull();
    }
    const finnhubEntries = res.telemetry.filter((t) => t.provider === "Finnhub");
    expect(finnhubEntries.every((t) => !t.ok)).toBe(true);
  });

  it("builds one-listing replay responses with the same rules", async () => {
    const store = replayStore();
    const res = await buildAssetReport("AAPLx", {
      now: LATER,
      env,
      cmc: restrictedCmc(store),
      finnhub: replayFinnhub(store, LATER).provider,
    });
    expect(res?.replay?.capturedAt).toBe("2026-12-03T16:21:35.000Z");
    expect(res?.rows[0]?.report.premiumPct).not.toBeNull();
  });
});

/** Builds a store with chosen recording times: quotes, one pools time per listing index, and Finnhub. */
function timedStore(times: { quotes: string; pools: string[]; finnhub: string }): SnapshotStore {
  const at = (body: string, fetchedAt: string): RecordedResponse => ({
    meta: { url: "https://example.test/recorded", status: 200, fetchedAt },
    body,
  });
  const entries: Record<string, RecordedResponse> = {
    [snapshotKey(QUOTES_PATH, QUOTES_PARAMS)]: at(RECORDED_QUOTES_BODY, times.quotes),
  };
  LISTINGS.forEach((listing, i) => {
    entries[snapshotKey(POOLS_PATH, poolsParams(listing.contractAddress))] = at(
      listing.id === "AAPLx" ? poolsAFixture.body : EMPTY_POOLS_BODY,
      times.pools[i] ?? times.quotes,
    );
  });
  const epoch = Math.floor(Date.parse(times.quotes) / 1000);
  entries[snapshotKey("/api/v1/quote", { symbol: "AAPL" })] = at(`{"c":345,"t":${epoch}}`, times.finnhub);
  entries[snapshotKey("/api/v1/quote", { symbol: "NVDA" })] = at(`{"c":148.5,"t":${epoch}}`, times.finnhub);
  return createMemorySnapshotStore(entries);
}

describe("replay evaluation instant", () => {
  it("evaluates at the latest recorded response across quotes, pools and Finnhub", async () => {
    const store = timedStore({
      quotes: "2026-12-03T16:21:33Z",
      pools: ["2026-12-03T16:21:37Z", "2026-12-03T16:21:40Z", "2026-12-03T16:21:37Z"],
      finnhub: "2026-12-03T16:21:44Z",
    });
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc: restrictedCmc(store),
      finnhub: replayFinnhub(store, LATER).provider,
    });
    expect(res.evaluatedAt).toBe("2026-12-03T16:21:44.000Z");
    expect(res.replay).toEqual({ capturedAt: "2026-12-03T16:21:44.000Z" });
    expect(res.snapshotNotice).toContain("captured 2026-12-03 16:21 UTC within 11 s;");
    expect(res.snapshotNotice).toContain("as of the latest recorded response.");
  });

  it("states the span with both minutes when the recordings are a minute or more apart", async () => {
    const store = timedStore({
      quotes: "2026-12-03T16:21:33Z",
      pools: [],
      finnhub: "2026-12-03T16:23:10Z",
    });
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc: restrictedCmc(store),
      finnhub: replayFinnhub(store, LATER).provider,
    });
    expect(res.snapshotNotice).toContain("captured between 2026-12-03 16:21 UTC and 2026-12-03 16:23 UTC;");
  });

  it("derives the session from the latest recording when it sits after a session boundary", async () => {
    const store = timedStore({
      quotes: "2026-12-03T14:29:55Z",
      pools: [],
      finnhub: "2026-12-03T14:30:05Z",
    });
    const res = await buildAssetReports({
      now: LATER,
      env,
      cmc: restrictedCmc(store),
      finnhub: replayFinnhub(store, LATER).provider,
    });
    expect(res.evaluatedAt).toBe("2026-12-03T14:30:05.000Z");
    expect(res.evaluatedSession.phase).toBe("REGULAR");
  });
});

describe("buildAssetReport", () => {
  it("returns the response for one listing", async () => {
    const res = await buildAssetReport("NVDAon", depsFor(fakeCmc().client));
    expect(res?.rows.map((r) => r.listing.id)).toEqual(["NVDAon"]);
    expect(res?.telemetry).toHaveLength(3);
  });

  it("returns null for an unknown id", async () => {
    const cmc = fakeCmc();
    expect(await buildAssetReport("nope", depsFor(cmc.client))).toBeNull();
    expect(cmc.get).not.toHaveBeenCalled();
  });
});
