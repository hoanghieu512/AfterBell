// This file is also run directly by Node from scripts/capture-snapshots.ts, so it may import types only.
import type { RecordedResponse } from "../providers/snapshots/index";

export type CmcRequest = { path: string; params: Record<string, string> };

export const CMC_QUOTES_PATH = "/v5/real-world-assets/quotes/latest";
export const CMC_POOLS_PATH = "/v1/dex/token/pools";

/** Builds the CMC requests for a registry: one quotes call for all RWA ids, then one pools call per listing. */
export function buildCmcRequests(
  listings: { contractAddress: string }[],
  rwaIds: number[],
): CmcRequest[] {
  const ids = [...new Set(rwaIds)].sort((a, b) => a - b);
  return [
    { path: CMC_QUOTES_PATH, params: { rwa_id: ids.join(",") } },
    ...listings.map((l) => ({
      path: CMC_POOLS_PATH,
      params: { platform: "solana", address: l.contractAddress },
    })),
  ];
}

export type CapturedCall = {
  name: string;
  url: string;
  status: number;
  fetchedAt: string;
  ms: number;
  body: string;
  apiKey: string;
};

/** Replaces every occurrence of the secret in the text. */
function redact(text: string, secret: string): string {
  return secret === "" ? text : text.split(secret).join("<REDACTED>");
}

/** Reads `status.error_code` from a CMC body; returns true only for 0 or "0". */
function hasZeroErrorCode(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return false;
    const status = (parsed as { status?: unknown }).status;
    if (typeof status !== "object" || status === null) return false;
    const code = (status as { error_code?: unknown }).error_code;
    return code === 0 || code === "0";
  } catch {
    return false;
  }
}

/**
 * Turns a captured call into a recorded snapshot with the key redacted everywhere,
 * or null when the call must not be written (HTTP status other than 200 or an error code other than 0).
 */
export function toRecordedSnapshot(call: CapturedCall): RecordedResponse | null {
  if (call.status !== 200) return null;
  if (!hasZeroErrorCode(call.body)) return null;
  return {
    meta: {
      name: call.name,
      url: redact(call.url, call.apiKey),
      status: call.status,
      fetchedAt: call.fetchedAt,
      ms: call.ms,
    },
    body: redact(call.body, call.apiKey),
  };
}

/** Returns true when the body parses to an object with a finite numeric `c > 0` and `t > 0`. */
function hasValidFinnhubQuote(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== "object" || parsed === null) return false;
    const { c, t } = parsed as { c?: unknown; t?: unknown };
    return typeof c === "number" && Number.isFinite(c) && c > 0 && typeof t === "number" && Number.isFinite(t) && t > 0;
  } catch {
    return false;
  }
}

/**
 * Turns a captured Finnhub quote into a recorded snapshot with the key redacted everywhere,
 * or null when the call must not be written (HTTP status other than 200, or `c` or `t` missing or not above 0).
 */
export function toRecordedFinnhubQuote(call: CapturedCall): RecordedResponse | null {
  if (call.status !== 200) return null;
  if (!hasValidFinnhubQuote(call.body)) return null;
  return {
    meta: {
      name: call.name,
      url: redact(call.url, call.apiKey),
      status: call.status,
      fetchedAt: call.fetchedAt,
      ms: call.ms,
    },
    body: redact(call.body, call.apiKey),
  };
}
