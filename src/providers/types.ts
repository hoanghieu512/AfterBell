/** Minimal fetch signature the providers depend on; the real `fetch` satisfies it and tests inject fakes. */
export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{ status: number; text(): Promise<string> }>;

/** Why a provider call produced no data. */
export type FailureReason =
  | "plan_restricted"
  | "rate_limited"
  | "error"
  | "no_snapshot"
  | "not_configured";

/**
 * Outcome of a provider call. Failure messages never contain a key, a header value
 * or a full URL with query string; they name the endpoint path only.
 */
export type ProviderResult<T> =
  | {
      ok: true;
      data: T;
      dataMode: "LIVE" | "RECORDED_SNAPSHOT";
      fetchedAt: string;
      httpStatus: number | null;
    }
  | {
      ok: false;
      reason: FailureReason;
      httpStatus: number | null;
      message: string;
    };
