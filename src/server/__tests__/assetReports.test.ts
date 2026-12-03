import { describe, expect, it, vi } from "vitest";
import type { ServerEnv } from "../../lib/env/serverEnv";
import { createCmcClient, type CmcClient } from "../../providers/cmc/client";
import { createFinnhubReferenceProvider } from "../../providers/finnhub/reference";
import { createMemorySnapshotStore, snapshotKey, type RecordedResponse } from "../../providers/snapshots";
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

  it("builds rows from recorded snapshots and flags stale on-chain data three days later", async () => {
    const asRecorded = (f: { meta: RecordedResponse["meta"]; body: string }): RecordedResponse => ({
      meta: f.meta,
      body: f.body,
    });
    const emptyPools: RecordedResponse = {
      meta: { url: "https://example.test/pools", status: 200, fetchedAt: "2026-12-03T15:46:52Z" },
      body: EMPTY_POOLS_BODY,
    };
    const entries: Record<string, RecordedResponse> = {
      [snapshotKey(QUOTES_PATH, QUOTES_PARAMS)]: asRecorded(quotesFixture),
    };
    for (const listing of LISTINGS) {
      entries[snapshotKey(POOLS_PATH, poolsParams(listing.contractAddress))] =
        listing.id === "AAPLx" ? asRecorded(poolsAFixture) : emptyPools;
    }
    const restricted = vi.fn<FetchLike>(async () => ({
      status: 403,
      text: async () => '{"status":{"error_code":1006}}',
    }));
    const cmc = createCmcClient({
      apiKey: FAKE_CMC_KEY,
      mode: "auto",
      fetchImpl: restricted,
      snapshots: createMemorySnapshotStore(entries),
    });

    const res = await buildAssetReports(depsFor(cmc));
    expect(res.rows).toHaveLength(3);
    const cmcEntries = res.telemetry.filter((t) => t.provider === "CoinMarketCap");
    expect(cmcEntries).toHaveLength(4);
    expect(cmcEntries.every((t) => t.ok && t.dataMode === "RECORDED_SNAPSHOT")).toBe(true);
    expect(res.snapshotNotice).toBe(
      "Live CMC Startup-tier access ended at submission close (09 Dec 2026 23:59 UTC). Showing recorded real API responses captured 2026-12-03 15:46 UTC.",
    );

    const later = new Date("2026-12-06T15:47:00.000Z");
    const stale = await buildAssetReports(depsFor(cmc, later));
    for (const row of stale.rows) {
      expect(row.report.signals.some((s) => s.code === "STALE_ONCHAIN_DATA")).toBe(true);
    }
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
