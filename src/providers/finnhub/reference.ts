import type { DataMode, PriceSnapshot } from "../../core/models";
import type { SessionPhase } from "../../core/session/marketSession";
import { snapshotKey, type SnapshotStore } from "../snapshots";
import type { FetchLike } from "../types";

export type FinnhubReferenceOptions = {
  apiKey: string | null;
  fetchImpl: FetchLike;
  baseUrl?: string;
  now?: () => Date;
  /** Store with recorded quotes, used only by `getRecordedReferencePrice`. */
  snapshots?: SnapshotStore;
};

export type FinnhubReferenceProvider = {
  getReferencePrice(symbol: string, session: { phase: SessionPhase }): Promise<PriceSnapshot>;
  /** Maps the recorded quote for the symbol; `fetchedAt` is the recording time and `dataMode` is RECORDED_SNAPSHOT. */
  getRecordedReferencePrice(symbol: string, session: { phase: SessionPhase }): Promise<PriceSnapshot>;
};

const DEFAULT_BASE_URL = "https://finnhub.io";

/** Path of the quote endpoint; also the first part of the snapshot key. */
export const FINNHUB_QUOTE_PATH = "/api/v1/quote";

/** Builds the snapshot key of the recorded quote for a symbol. */
export function finnhubSnapshotKey(symbol: string): string {
  return snapshotKey(FINNHUB_QUOTE_PATH, { symbol });
}

/** Builds the UNAVAILABLE snapshot. */
function unavailableSnapshot(fetchedAt: string, dataMode: DataMode): PriceSnapshot {
  return {
    priceUsd: null,
    priceType: "UNAVAILABLE",
    source: "Finnhub",
    sourceTimestamp: null,
    fetchedAt,
    dataMode,
  };
}

/**
 * Maps a Finnhub quote body to a price snapshot. Shared by the live and the recorded path.
 * The body must parse to an object with a finite `c > 0` and a finite `t > 0`; anything else is UNAVAILABLE.
 */
export function mapFinnhubQuote(
  body: string,
  session: { phase: SessionPhase },
  meta: { fetchedAt: string; dataMode: DataMode },
): PriceSnapshot {
  const unavailable = unavailableSnapshot(meta.fetchedAt, meta.dataMode);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return unavailable;
  }
  if (typeof parsed !== "object" || parsed === null) return unavailable;
  const { c, t } = parsed as { c?: unknown; t?: unknown };
  if (typeof c !== "number" || !Number.isFinite(c) || c <= 0) return unavailable;
  if (typeof t !== "number" || !Number.isFinite(t) || t <= 0) return unavailable;

  return {
    priceUsd: c,
    // Off-hours semantics of `c` and `t` are still to be confirmed against a live after-close
    // response; the risk engine rejects the price if `t` is older than the latest regular close.
    priceType: session.phase === "REGULAR" ? "LIVE_TRADFI" : "LAST_OFFICIAL_CLOSE",
    source: "Finnhub",
    sourceTimestamp: new Date(t * 1000).toISOString(),
    fetchedAt: meta.fetchedAt,
    dataMode: meta.dataMode,
  };
}

/** Creates a Finnhub quote provider; the key travels in a header and never in the URL. */
export function createFinnhubReferenceProvider(opts: FinnhubReferenceOptions): FinnhubReferenceProvider {
  const baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
  const now = opts.now ?? ((): Date => new Date());

  return {
    /** Returns the quote as LIVE_TRADFI in the regular session, else LAST_OFFICIAL_CLOSE, or UNAVAILABLE on any failure. */
    async getReferencePrice(symbol, session): Promise<PriceSnapshot> {
      const fetchedAt = now().toISOString();
      const unavailable = unavailableSnapshot(fetchedAt, "LIVE");
      if (opts.apiKey === null) return unavailable;

      let status: number;
      let body: string;
      try {
        const res = await opts.fetchImpl(
          `${baseUrl}${FINNHUB_QUOTE_PATH}?symbol=${encodeURIComponent(symbol)}`,
          { method: "GET", headers: { "X-Finnhub-Token": opts.apiKey } },
        );
        status = res.status;
        body = await res.text();
      } catch {
        return unavailable;
      }
      if (status !== 200) return unavailable;

      return mapFinnhubQuote(body, session, { fetchedAt, dataMode: "LIVE" });
    },

    /** Maps the recorded quote, or returns UNAVAILABLE when it is missing, not HTTP 200 or invalid. */
    async getRecordedReferencePrice(symbol, session): Promise<PriceSnapshot> {
      const fallback = unavailableSnapshot(now().toISOString(), "RECORDED_SNAPSHOT");
      if (opts.snapshots === undefined) return fallback;
      let recorded;
      try {
        recorded = await opts.snapshots.read(finnhubSnapshotKey(symbol));
      } catch {
        return fallback;
      }
      if (recorded === null) return fallback;
      const meta = { fetchedAt: recorded.meta.fetchedAt, dataMode: "RECORDED_SNAPSHOT" as const };
      if (recorded.meta.status !== 200) return unavailableSnapshot(meta.fetchedAt, meta.dataMode);
      return mapFinnhubQuote(recorded.body, session, meta);
    },
  };
}
