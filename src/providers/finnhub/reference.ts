import type { PriceSnapshot } from "../../core/models";
import type { SessionPhase } from "../../core/session/marketSession";
import type { FetchLike } from "../types";

export type FinnhubReferenceOptions = {
  apiKey: string | null;
  fetchImpl: FetchLike;
  baseUrl?: string;
  now?: () => Date;
};

export type FinnhubReferenceProvider = {
  getReferencePrice(symbol: string, session: { phase: SessionPhase }): Promise<PriceSnapshot>;
};

const DEFAULT_BASE_URL = "https://finnhub.io";

/** Creates a Finnhub quote provider; the key travels in a header and never in the URL. */
export function createFinnhubReferenceProvider(opts: FinnhubReferenceOptions): FinnhubReferenceProvider {
  const baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
  const now = opts.now ?? ((): Date => new Date());

  return {
    /** Returns the quote as LIVE_TRADFI in the regular session, else LAST_OFFICIAL_CLOSE, or UNAVAILABLE on any failure. */
    async getReferencePrice(symbol, session): Promise<PriceSnapshot> {
      const fetchedAt = now().toISOString();
      const unavailable: PriceSnapshot = {
        priceUsd: null,
        priceType: "UNAVAILABLE",
        source: "Finnhub",
        sourceTimestamp: null,
        fetchedAt,
        dataMode: "LIVE",
      };
      if (opts.apiKey === null) return unavailable;

      let status: number;
      let body: string;
      try {
        const res = await opts.fetchImpl(
          `${baseUrl}/api/v1/quote?symbol=${encodeURIComponent(symbol)}`,
          { method: "GET", headers: { "X-Finnhub-Token": opts.apiKey } },
        );
        status = res.status;
        body = await res.text();
      } catch {
        return unavailable;
      }
      if (status !== 200) return unavailable;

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
        fetchedAt,
        dataMode: "LIVE",
      };
    },
  };
}
