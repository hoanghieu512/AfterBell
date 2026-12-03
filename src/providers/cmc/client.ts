import { snapshotKey, type RecordedResponse, type SnapshotStore } from "../snapshots";
import type { FailureReason, FetchLike, ProviderResult } from "../types";

export type CmcClassification = "ok" | "plan_restricted" | "rate_limited" | "error";

export type CmcClientOptions = {
  apiKey: string | null;
  mode: "auto" | "live" | "snapshot";
  fetchImpl: FetchLike;
  snapshots: SnapshotStore;
  baseUrl?: string;
  now?: () => Date;
};

export type CmcClient = {
  get(path: string, params: Record<string, string>): Promise<ProviderResult<unknown>>;
};

const DEFAULT_BASE_URL = "https://pro-api.coinmarketcap.com";
const RATE_LIMIT_CODES = new Set([1008, 1009, 1010, 1011]);

/** Reads `status.error_code` as a number (accepts numbers and numeric strings), or null when absent, or NaN when malformed. */
function readErrorCode(parsed: unknown): number | null {
  if (typeof parsed !== "object" || parsed === null) return null;
  const status = (parsed as { status?: unknown }).status;
  if (typeof status !== "object" || status === null) return null;
  const raw = (status as { error_code?: unknown }).error_code;
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && raw.trim() !== "") return Number(raw);
  return Number.NaN;
}

/**
 * Classifies a CMC response: 200 with error code 0 or absent is ok, 1006 is plan_restricted,
 * HTTP 429 or codes 1008 to 1011 are rate_limited, everything else is error.
 */
export function classifyCmcResponse(httpStatus: number, body: string): CmcClassification {
  // Error codes come from the CMC documentation and have not been observed live yet.
  let parsed: unknown;
  let parseable = true;
  try {
    parsed = JSON.parse(body);
  } catch {
    parseable = false;
  }
  const code = parseable ? readErrorCode(parsed) : null;
  if (code === 1006) return "plan_restricted";
  if (httpStatus === 429 || (code !== null && RATE_LIMIT_CODES.has(code))) return "rate_limited";
  if (!parseable || typeof parsed !== "object" || parsed === null) return "error";
  if (httpStatus === 200 && (code === null || code === 0)) return "ok";
  return "error";
}

/** Builds the request URL from base, path and params. */
function buildUrl(baseUrl: string, path: string, params: Record<string, string>): string {
  const query = new URLSearchParams(params).toString();
  return query === "" ? `${baseUrl}${path}` : `${baseUrl}${path}?${query}`;
}

/** Builds a failure result whose message names the endpoint path only. */
function failure(
  reason: FailureReason,
  httpStatus: number | null,
  path: string,
  detail: string,
): ProviderResult<unknown> {
  return { ok: false, reason, httpStatus, message: `CoinMarketCap ${path}: ${detail}` };
}

/** Creates a CoinMarketCap client that classifies responses and falls back to recorded snapshots by mode. */
export function createCmcClient(opts: CmcClientOptions): CmcClient {
  const baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
  const now = opts.now ?? ((): Date => new Date());

  /** Returns a usable snapshot result, or null when the snapshot is missing, not HTTP 200 or not an ok body. */
  async function fromSnapshot(
    path: string,
    params: Record<string, string>,
  ): Promise<ProviderResult<unknown> | null> {
    let recorded: RecordedResponse | null;
    try {
      recorded = await opts.snapshots.read(snapshotKey(path, params));
    } catch {
      return null;
    }
    if (recorded === null) return null;
    if (recorded.meta.status !== 200) return null;
    if (classifyCmcResponse(recorded.meta.status, recorded.body) !== "ok") return null;
    try {
      return {
        ok: true,
        data: JSON.parse(recorded.body),
        dataMode: "RECORDED_SNAPSHOT",
        fetchedAt: recorded.meta.fetchedAt,
        httpStatus: recorded.meta.status,
      };
    } catch {
      return null;
    }
  }

  /** Returns the snapshot when one is usable, else a no_snapshot failure. */
  async function snapshotOrMissing(
    path: string,
    params: Record<string, string>,
  ): Promise<ProviderResult<unknown>> {
    const snap = await fromSnapshot(path, params);
    return snap ?? failure("no_snapshot", null, path, "no usable recorded snapshot");
  }

  return {
    /** Fetches a CMC endpoint according to the client mode and returns parsed JSON or a classified failure. */
    async get(path, params): Promise<ProviderResult<unknown>> {
      if (opts.mode === "snapshot") return snapshotOrMissing(path, params);

      if (opts.apiKey === null) {
        if (opts.mode === "auto") return snapshotOrMissing(path, params);
        return failure("not_configured", null, path, "API key is not configured");
      }

      const fetchedAt = now().toISOString();
      let status: number;
      let body: string;
      try {
        const res = await opts.fetchImpl(buildUrl(baseUrl, path, params), {
          method: "GET",
          headers: { "X-CMC_PRO_API_KEY": opts.apiKey, Accept: "application/json" },
        });
        status = res.status;
        body = await res.text();
      } catch {
        return failure("error", null, path, "network error");
      }

      const kind = classifyCmcResponse(status, body);
      if (kind === "ok") {
        try {
          return { ok: true, data: JSON.parse(body), dataMode: "LIVE", fetchedAt, httpStatus: status };
        } catch {
          return failure("error", status, path, "unparseable response body");
        }
      }
      if (kind === "plan_restricted" && opts.mode === "auto") return snapshotOrMissing(path, params);
      return failure(kind, status, path, `request failed with ${kind}`);
    },
  };
}
