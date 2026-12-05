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
  /** Live market session at `generatedAt`. */
  session: MarketSession;
  /** Instant the risk evaluation refers to: the latest recorded response used in replay, else `generatedAt`. */
  evaluatedAt: string;
  /** Market session at `evaluatedAt`. */
  evaluatedSession: MarketSession;
  /** Set when recorded CMC and Finnhub responses are replayed; `capturedAt` is the ISO capture time. */
  replay: { capturedAt: string } | null;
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
  /** CMC client in `snapshot` mode over the same store; used to complete a replay with recorded data. */
  cmcReplay?: CmcClient;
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

/** Builds the notice shown in replay mode from the earliest and latest recorded capture times used. */
function buildReplayNotice(earliestIso: string, latestIso: string): string {
  const spanMs = Math.max(0, Date.parse(latestIso) - Date.parse(earliestIso));
  const spanSeconds = Math.max(1, Math.ceil(spanMs / 1000));
  const when =
    spanMs < 60_000
      ? `captured ${formatUtcMinute(earliestIso)} within ${spanSeconds} s`
      : `captured between ${formatUtcMinute(earliestIso)} and ${formatUtcMinute(latestIso)}`;
  return `Live CMC Startup-tier access ended at submission close (09 Dec 2026 23:59 UTC). Replaying recorded real API responses from CoinMarketCap and Finnhub ${when}; prices, session and signals are evaluated as of the latest recorded response.`;
}

/** True when the result is a successful recorded snapshot. */
function isRecorded(result: ProviderResult<unknown>): boolean {
  return result.ok && result.dataMode === "RECORDED_SNAPSHOT";
}

/** Earliest and latest capture instants among the recorded results used in a replay. */
type ReplaySpan = { earliest: string; latest: string };

/**
 * Returns the earliest and latest `fetchedAt` among the given ISO strings, ignoring unparseable ones.
 * Null when none parses.
 */
function spanOf(times: readonly string[]): ReplaySpan | null {
  let span: { e: number; l: number; eIso: string; lIso: string } | null = null;
  for (const iso of times) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) continue;
    if (span === null) span = { e: t, l: t, eIso: iso, lIso: iso };
    else {
      if (t < span.e) {
        span.e = t;
        span.eIso = iso;
      }
      if (t > span.l) {
        span.l = t;
        span.lIso = iso;
      }
    }
  }
  return span === null ? null : { earliest: span.eIso, latest: span.lIso };
}

/** Capture times of the recorded CMC results (quotes and pools) that were served from a snapshot. */
function recordedCmcTimes(quotes: ProviderResult<unknown>, pools: ProviderResult<unknown>[]): string[] {
  const times: string[] = [];
  for (const r of [quotes, ...pools]) {
    if (r.ok && r.dataMode === "RECORDED_SNAPSHOT") times.push(r.fetchedAt);
  }
  return times;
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

  // CMC calls run first and in parallel; they decide whether the response is a replay.
  let [quotes, pools] = await Promise.all([
    deps.cmc.get(quotesReq.path, quotesReq.params),
    Promise.all(poolsReqs.map((r) => deps.cmc.get(r.path, r.params))),
  ]);

  let replayActive = quotes.ok && quotes.dataMode === "RECORDED_SNAPSHOT";
  replayActive = replayActive || pools.some(isRecorded);
  const replayClient = deps.cmcReplay;
  if (replayActive && replayClient !== undefined) {
    // Repeat every call that is not already a recorded snapshot, so one consistent recorded set is used.
    [quotes, pools] = await Promise.all([
      isRecorded(quotes) ? quotes : replayClient.get(quotesReq.path, quotesReq.params),
      Promise.all(
        poolsReqs.map((r, i) => {
          const current = pools[i];
          return current !== undefined && isRecorded(current) ? current : replayClient.get(r.path, r.params);
        }),
      ),
    ]);
  }

  // In replay the evaluation instant is the latest recorded response used. The Finnhub mapping needs the
  // session phase, which depends on that instant, so the recorded capture times are read first (the phase
  // only changes `priceType`, never `fetchedAt`), then the references are mapped with the right phase.
  const replayRun = replayActive;
  let replaySpan: ReplaySpan | null = null;
  if (replayRun) {
    const probes = await Promise.all(
      symbols.map((s) => deps.finnhub.getRecordedReferencePrice(s, { phase: session.phase })),
    );
    const times = recordedCmcTimes(quotes, pools);
    for (const probe of probes) {
      if (probe.priceType !== "UNAVAILABLE") times.push(probe.fetchedAt);
    }
    replaySpan = spanOf(times);
  }
  const replayAtIso = replayRun ? (replaySpan?.latest ?? nowIso) : null;
  const evaluatedAt = replayAtIso === null ? now : new Date(replayAtIso);
  const evaluatedSession = replayAtIso === null ? session : getMarketSession(evaluatedAt);

  const references = await Promise.all(
    symbols.map((s) =>
      replayAtIso === null
        ? deps.finnhub.getReferencePrice(s, { phase: session.phase })
        : deps.finnhub.getRecordedReferencePrice(s, { phase: evaluatedSession.phase }),
    ),
  );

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
        cacheAgeSeconds: ok && replayAtIso === null ? cacheAge(deps, finnhubUrl(symbol)) : null,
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
      const evaluatedIso = evaluatedAt.toISOString();
      const meta = { fetchedAt: evaluatedIso, dataMode: "LIVE" as const };
      onchainPrice = {
        priceUsd: null,
        priceType: "ONCHAIN_TOKEN_PRICE",
        source: "CoinMarketCap RWA quotes",
        sourceTimestamp: null,
        fetchedAt: evaluatedIso,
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
        phase: evaluatedSession.phase,
        referencePolicy: evaluatedSession.referencePolicy,
        lastRegularClose: evaluatedSession.lastRegularClose,
      },
      now: evaluatedAt,
    });
    return { listing: listingFields, underlying: underlyingAsset, aggregatePrice, report };
  });

  return {
    generatedAt: nowIso,
    session,
    evaluatedAt: evaluatedAt.toISOString(),
    evaluatedSession,
    replay: replayAtIso === null ? null : { capturedAt: new Date(replayAtIso).toISOString() },
    cmcDataMode: deps.env.cmcDataMode,
    rows,
    telemetry,
    snapshotNotice:
      replayAtIso === null
        ? null
        : buildReplayNotice(replaySpan?.earliest ?? replayAtIso, replaySpan?.latest ?? replayAtIso),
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
