import type { AssetRiskReport, PriceSnapshot, TokenizedListing, UnderlyingAsset } from "../core/models";
import { evaluateRisk } from "../core/risk/riskEngine";
import { getMarketSession, type MarketSession } from "../core/session/marketSession";
import type { ServerEnv } from "../lib/env/serverEnv";
import type { CmcClient } from "../providers/cmc/client";
import { mapAggregatePrice, mapPoolsFromDex, mapTokenPriceFromQuotes } from "../providers/cmc/mappers";
import type { FinnhubReferenceProvider } from "../providers/finnhub/reference";
import type { ProviderResult } from "../providers/types";
import { LISTINGS, UNDERLYING_ASSETS } from "../registry";
import { buildCmcRequests, CMC_QUOTES_PATH } from "./cmcRequests";

export type EndpointTelemetry = {
  provider: "CoinMarketCap" | "Finnhub";
  /** Path plus a short label such as the token symbol. Never a full URL with a query string. */
  endpoint: string;
  ok: boolean;
  reason: string | null;
  httpStatus: number | null;
  dataMode: "LIVE" | "RECORDED_SNAPSHOT" | null;
  fetchedAt: string | null;
  cacheAgeSeconds: number | null;
};

export type AssetRow = {
  listing: TokenizedListing;
  underlying: UnderlyingAsset;
  aggregatePrice: PriceSnapshot;
  report: AssetRiskReport;
};

export type AssetsResponse = {
  generatedAt: string;
  session: MarketSession;
  cmcDataMode: "auto" | "live" | "snapshot";
  rows: AssetRow[];
  telemetry: EndpointTelemetry[];
  snapshotNotice: string | null;
};

export type AssetReportDeps = {
  now: Date;
  env: ServerEnv;
  cmc: CmcClient;
  finnhub: FinnhubReferenceProvider;
  /** Epoch milliseconds when the URL was cached, or null. Used only to show cache age in telemetry. */
  cachedAt?: (url: string) => number | null;
};

type Listing = (typeof LISTINGS)[number];

const CMC_BASE_URL = "https://pro-api.coinmarketcap.com";
const FINNHUB_BASE_URL = "https://finnhub.io";
const FINNHUB_QUOTE_PATH = "/api/v1/quote";

/** Builds the URL the CMC client requests, used only as a cache lookup key. */
function cmcUrl(path: string, params: Record<string, string>): string {
  return `${CMC_BASE_URL}${path}?${new URLSearchParams(params).toString()}`;
}

/** Builds the URL the Finnhub provider requests, used only as a cache lookup key. */
function finnhubUrl(symbol: string): string {
  return `${FINNHUB_BASE_URL}${FINNHUB_QUOTE_PATH}?symbol=${encodeURIComponent(symbol)}`;
}

/** Returns the cache age in seconds for a URL, or null when it is not cached or no lookup is available. */
function cacheAge(deps: AssetReportDeps, url: string): number | null {
  const at = deps.cachedAt?.(url) ?? null;
  return at === null ? null : Math.max(0, (deps.now.getTime() - at) / 1000);
}

/** Converts a CMC provider result into a telemetry entry. */
function cmcTelemetry(
  endpoint: string,
  result: ProviderResult<unknown>,
  cacheAgeSeconds: number | null,
): EndpointTelemetry {
  if (!result.ok) {
    return {
      provider: "CoinMarketCap",
      endpoint,
      ok: false,
      reason: result.reason,
      httpStatus: result.httpStatus,
      dataMode: null,
      fetchedAt: null,
      cacheAgeSeconds: null,
    };
  }
  return {
    provider: "CoinMarketCap",
    endpoint,
    ok: true,
    reason: null,
    httpStatus: result.httpStatus,
    dataMode: result.dataMode,
    fetchedAt: result.fetchedAt,
    // A recorded snapshot never passed through the HTTP cache.
    cacheAgeSeconds: result.dataMode === "LIVE" ? cacheAgeSeconds : null,
  };
}

/** Formats an ISO instant as `YYYY-MM-DD HH:MM UTC`. */
function formatUtcMinute(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** Builds the notice shown when any CMC data came from recorded snapshots, or null. */
function buildSnapshotNotice(results: ProviderResult<unknown>[]): string | null {
  let earliest: number | null = null;
  let earliestIso = "";
  for (const r of results) {
    if (!r.ok || r.dataMode !== "RECORDED_SNAPSHOT") continue;
    const t = Date.parse(r.fetchedAt);
    if (Number.isNaN(t)) continue;
    if (earliest === null || t < earliest) {
      earliest = t;
      earliestIso = r.fetchedAt;
    }
  }
  if (earliest === null) {
    return results.some((r) => r.ok && r.dataMode === "RECORDED_SNAPSHOT")
      ? "Live CMC Startup-tier access ended at submission close (09 Dec 2026 23:59 UTC). Showing recorded real API responses."
      : null;
  }
  return `Live CMC Startup-tier access ended at submission close (09 Dec 2026 23:59 UTC). Showing recorded real API responses captured ${formatUtcMinute(earliestIso)}.`;
}

/** Builds the response for the given listings; the quotes call always covers every registry asset. */
async function buildFor(listings: Listing[], deps: AssetReportDeps): Promise<AssetsResponse> {
  const { now } = deps;
  const session = getMarketSession(now);
  const nowIso = now.toISOString();
  const underlyingOf = (listing: Listing): (typeof UNDERLYING_ASSETS)[number] => {
    const u = UNDERLYING_ASSETS.find((a) => a.id === listing.underlyingAssetId);
    if (u === undefined) throw new Error(`registry listing ${listing.id} has no underlying asset`);
    return u;
  };

  const requests = buildCmcRequests(
    listings,
    UNDERLYING_ASSETS.map((a) => a.rwaId),
  );
  const quotesReq = requests[0];
  if (quotesReq === undefined) throw new Error("missing quotes request");
  const poolsReqs = requests.slice(1);

  const symbols = [...new Set(listings.map((l) => underlyingOf(l).symbol))];

  // Calls run in parallel; telemetry is assembled afterwards in call order.
  const [quotes, pools, references] = await Promise.all([
    deps.cmc.get(quotesReq.path, quotesReq.params),
    Promise.all(poolsReqs.map((r) => deps.cmc.get(r.path, r.params))),
    Promise.all(symbols.map((s) => deps.finnhub.getReferencePrice(s, { phase: session.phase }))),
  ]);

  const telemetry: EndpointTelemetry[] = [
    cmcTelemetry(CMC_QUOTES_PATH + " (all assets)", quotes, cacheAge(deps, cmcUrl(quotesReq.path, quotesReq.params))),
    ...listings.map((listing, i) => {
      const req = poolsReqs[i];
      const result = pools[i];
      if (req === undefined || result === undefined) throw new Error("missing pools request");
      return cmcTelemetry(
        `${req.path} (${listing.tokenSymbol})`,
        result,
        cacheAge(deps, cmcUrl(req.path, req.params)),
      );
    }),
    ...symbols.map((symbol, i): EndpointTelemetry => {
      const ref = references[i];
      if (ref === undefined) throw new Error("missing reference");
      const ok = ref.priceType !== "UNAVAILABLE";
      return {
        provider: "Finnhub",
        endpoint: `${FINNHUB_QUOTE_PATH} (${symbol})`,
        ok,
        reason: ok ? null : "unavailable",
        httpStatus: null,
        dataMode: ok ? ref.dataMode : null,
        fetchedAt: ok ? ref.fetchedAt : null,
        cacheAgeSeconds: ok ? cacheAge(deps, finnhubUrl(symbol)) : null,
      };
    }),
  ];

  const rows: AssetRow[] = listings.map((listing, i) => {
    const underlying = underlyingOf(listing);
    const { rwaId, ...underlyingAsset } = underlying;
    void rwaId;
    const poolsResult = pools[i];
    const reference = references[symbols.indexOf(underlying.symbol)];
    if (poolsResult === undefined || reference === undefined) throw new Error("missing provider result");

    let onchainPrice: PriceSnapshot;
    let aggregatePrice: PriceSnapshot;
    if (quotes.ok) {
      const meta = { fetchedAt: quotes.fetchedAt, dataMode: quotes.dataMode };
      onchainPrice = mapTokenPriceFromQuotes(quotes.data, underlying.rwaId, listing.cmcCryptoId, meta);
      aggregatePrice = mapAggregatePrice(quotes.data, underlying.rwaId, meta);
    } else {
      const meta = { fetchedAt: nowIso, dataMode: "LIVE" as const };
      onchainPrice = {
        priceUsd: null,
        priceType: "ONCHAIN_TOKEN_PRICE",
        source: "CoinMarketCap RWA quotes",
        sourceTimestamp: null,
        fetchedAt: nowIso,
        dataMode: "LIVE",
      };
      aggregatePrice = mapAggregatePrice(null, underlying.rwaId, meta);
    }

    const poolSnapshots = poolsResult.ok
      ? mapPoolsFromDex(poolsResult.data, listing.contractAddress, {
          fetchedAt: poolsResult.fetchedAt,
          dataMode: poolsResult.dataMode,
        })
      : [];

    const { cmcCryptoId, ...listingFields } = listing;
    void cmcCryptoId;
    const report = evaluateRisk({
      underlyingAssetId: underlying.id,
      tokenizedListingId: listing.id,
      referencePrice: reference,
      onchainPrice,
      pools: poolSnapshots,
      session: {
        phase: session.phase,
        referencePolicy: session.referencePolicy,
        lastRegularClose: session.lastRegularClose,
      },
      now,
    });
    return { listing: listingFields, underlying: underlyingAsset, aggregatePrice, report };
  });

  return {
    generatedAt: nowIso,
    session,
    cmcDataMode: deps.env.cmcDataMode,
    rows,
    telemetry,
    snapshotNotice: buildSnapshotNotice([quotes, ...pools]),
  };
}

/** Builds a risk report for every registry listing, with per-endpoint telemetry. Provider failures never throw. */
export function buildAssetReports(deps: AssetReportDeps): Promise<AssetsResponse> {
  return buildFor(LISTINGS, deps);
}

/**
 * Builds the response for one listing id, or null when the id is unknown.
 * The quotes call still covers every registry asset so it shares cache and snapshot entries with the full list.
 */
export async function buildAssetReport(id: string, deps: AssetReportDeps): Promise<AssetsResponse | null> {
  const listing = LISTINGS.find((l) => l.id === id);
  if (listing === undefined) return null;
  return buildFor([listing], deps);
}
