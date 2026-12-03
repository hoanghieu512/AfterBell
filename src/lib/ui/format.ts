const ET_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const RISK_ORDER: Record<string, number> = {
  ALERT: 0,
  INSUFFICIENT_DATA: 1,
  WATCH: 2,
  NORMAL: 3,
};

const STALE_OR_INSUFFICIENT = new Set(["STALE_REFERENCE", "STALE_ONCHAIN_DATA", "INSUFFICIENT_DATA"]);

export type SortableRow = {
  report: {
    riskState: string;
    premiumPct: number | null;
  };
};

export type CountableRow = {
  report: {
    riskState: string;
    signals?: readonly { code: string }[] | null;
  };
};

export type OverviewCounts = {
  monitored: number;
  withWarnings: number;
  staleOrInsufficient: number;
};

export type TelemetryModeEntry = {
  provider: string;
  dataMode: string | null;
};

type EtParts = { hour: string; minute: string; second: string };

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function isFiniteNumber(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

function etParts(date: Date): EtParts | null {
  if (Number.isNaN(date.getTime())) return null;
  const fields: Record<string, string> = {};
  for (const part of ET_CLOCK.formatToParts(date)) {
    if (part.type === "hour" || part.type === "minute" || part.type === "second") {
      fields[part.type] = part.value;
    }
  }
  const hour = fields.hour;
  const minute = fields.minute;
  const second = fields.second;
  if (hour === undefined || minute === undefined || second === undefined) return null;
  const hourNumber = Number(hour);
  const minuteNumber = Number(minute);
  const secondNumber = Number(second);
  if (!Number.isFinite(hourNumber) || !Number.isFinite(minuteNumber) || !Number.isFinite(secondNumber)) return null;
  return {
    hour: pad2(hourNumber % 24),
    minute: pad2(minuteNumber),
    second: pad2(secondNumber),
  };
}

/** Two decimal USD, or N/A when the value is missing or not finite. */
export function formatUsdPrice(n: number | null): string {
  if (!isFiniteNumber(n)) return "N/A";
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

/** Compact USD: plain under 1K, one decimal for K, two decimals for M and B. */
export function formatCompactUsd(n: number | null): string {
  if (!isFiniteNumber(n) || n < 0) return "N/A";
  if (n < 1_000) {
    const rounded = Math.round(n);
    if (rounded >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
    return `$${rounded}`;
  }
  if (n < 1_000_000) {
    const thousands = n / 1_000;
    if (thousands >= 999.95) return `$${(n / 1_000_000).toFixed(2)}M`;
    return `$${thousands.toFixed(1)}K`;
  }
  if (n < 1_000_000_000) {
    const millions = n / 1_000_000;
    if (millions >= 999.995) return `$${(n / 1_000_000_000).toFixed(2)}B`;
    return `$${millions.toFixed(2)}M`;
  }
  return `$${(n / 1_000_000_000).toFixed(2)}B`;
}

/** Signed percent with two decimals. Zero has no sign. Null and non-finite values are N/A. */
export function formatSignedPct(n: number | null): string {
  if (!isFiniteNumber(n)) return "N/A";
  const body = Math.abs(n).toFixed(2);
  if (body === "0.00") return "0.00%";
  return `${n > 0 ? "+" : "-"}${body}%`;
}

/** HH:MM in America/New_York, or N/A when the instant is missing or invalid. */
export function formatEt(iso: string | null): string {
  if (iso === null) return "N/A";
  const parts = etParts(new Date(iso));
  if (parts === null) return "N/A";
  return `${parts.hour}:${parts.minute} ET`;
}

/** HH:MM:SS in America/New_York, or N/A when the instant is missing or invalid. */
export function formatEtHms(iso: string | null): string {
  if (iso === null) return "N/A";
  const parts = etParts(new Date(iso));
  if (parts === null) return "N/A";
  return `${parts.hour}:${parts.minute}:${parts.second} ET`;
}

/** Whole-unit age. Future instants clamp to 0s. */
export function formatAge(iso: string | null, now: Date): string {
  if (iso === null) return "N/A";
  const then = Date.parse(iso);
  if (Number.isNaN(then) || Number.isNaN(now.getTime())) return "N/A";
  let seconds = Math.floor((now.getTime() - then) / 1000);
  if (seconds < 0) seconds = 0;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** Countdown from milliseconds. Leading unit is unpadded; later units are two digits. */
export function formatCountdown(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0s";
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = pad2(minutes);
  const ss = pad2(seconds);
  if (hours > 0) return `${hours}h ${mm}m ${ss}s`;
  if (minutes > 0) return `${minutes}m ${ss}s`;
  return `${seconds}s`;
}

/** Advances an HH:MM:SS New York reading by elapsed milliseconds, wrapping at midnight. */
export function advanceNyClock(nyTime: string, elapsedMs: number): string {
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(nyTime);
  if (match === null) return "N/A";
  const hourText = match[1];
  const minuteText = match[2];
  const secondText = match[3];
  if (hourText === undefined || minuteText === undefined || secondText === undefined) return "N/A";
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);
  if (hour > 23 || minute > 59 || second > 59) return "N/A";
  const extra = Number.isFinite(elapsedMs) ? Math.max(0, Math.floor(elapsedMs / 1000)) : 0;
  const wrapped = (hour * 3600 + minute * 60 + second + extra) % 86_400;
  const h = Math.floor(wrapped / 3600);
  const m = Math.floor((wrapped % 3600) / 60);
  const s = wrapped % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(s)} ET`;
}

/** Reference sub-label for the radar. Aggregate and unavailable prices have no clock time. */
export function referenceLabel(priceType: string, sourceTimestamp: string | null): string {
  if (priceType === "LIVE_TRADFI") return `Live \u00B7 ${formatEt(sourceTimestamp)}`;
  if (priceType === "LAST_OFFICIAL_CLOSE") return `Last Close \u00B7 ${formatEt(sourceTimestamp)}`;
  if (priceType === "TOKENIZED_AGGREGATE") return "Tokenized aggregate";
  return "Unavailable";
}

/** Order size as a percent of pool liquidity. Null when either side cannot support a ratio. */
export function indicativeLiquidityShare(amountUsd: number, liquidityUsd: number | null): number | null {
  if (!isFiniteNumber(liquidityUsd) || liquidityUsd <= 0) return null;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return null;
  return (amountUsd / liquidityUsd) * 100;
}

/** Words for an indicative liquidity share. Null means the pool liquidity is missing. */
export function indicativeLiquidityLabel(sharePct: number | null): string {
  if (sharePct === null || !Number.isFinite(sharePct)) return "No pool liquidity data";
  if (sharePct < 1) return "Small relative to the largest pool";
  if (sharePct < 5) return "Material share of the largest pool";
  return "Large share of the largest pool; expect significant price movement";
}

function riskOrder(state: string): number {
  return RISK_ORDER[state] ?? 4;
}

function absolutePremium(value: number | null): number | null {
  if (!isFiniteNumber(value)) return null;
  return Math.abs(value);
}

/** ALERT, INSUFFICIENT_DATA, WATCH, NORMAL, then absolute premium descending. Null premiums last. Stable. */
export function sortRows<T extends SortableRow>(rows: readonly T[]): T[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const byRisk = riskOrder(a.row.report.riskState) - riskOrder(b.row.report.riskState);
      if (byRisk !== 0) return byRisk;
      const aPremium = absolutePremium(a.row.report.premiumPct);
      const bPremium = absolutePremium(b.row.report.premiumPct);
      if (aPremium === null && bPremium === null) return a.index - b.index;
      if (aPremium === null) return 1;
      if (bPremium === null) return -1;
      if (aPremium !== bPremium) return bPremium - aPremium;
      return a.index - b.index;
    })
    .map((entry) => entry.row);
}

/** Overview counts. A row can sit in both warning and stale buckets. */
export function countOverview(rows: readonly CountableRow[]): OverviewCounts {
  let withWarnings = 0;
  let staleOrInsufficient = 0;
  for (const row of rows) {
    const state = row.report.riskState;
    const signals = row.report.signals ?? [];
    if (state === "WATCH" || state === "ALERT") withWarnings += 1;
    const staleSignal = signals.some((signal) => STALE_OR_INSUFFICIENT.has(signal.code));
    if (state === "INSUFFICIENT_DATA" || staleSignal) staleOrInsufficient += 1;
  }
  return { monitored: rows.length, withWarnings, staleOrInsufficient };
}

/** LIVE unless any CoinMarketCap entry was served from a recorded snapshot. */
export function dataModeOf(telemetry: readonly TelemetryModeEntry[]): "LIVE" | "RECORDED_SNAPSHOT" {
  for (const entry of telemetry) {
    if (entry.provider === "CoinMarketCap" && entry.dataMode === "RECORDED_SNAPSHOT") return "RECORDED_SNAPSHOT";
  }
  return "LIVE";
}

/** First pool in the given order with a finite liquidity figure. The API sorts nulls last. */
export function firstReportedPool<T extends { liquidityUsd: number | null }>(pools: readonly T[]): T | null {
  for (const pool of pools) {
    if (typeof pool.liquidityUsd === "number" && Number.isFinite(pool.liquidityUsd)) return pool;
  }
  return null;
}

/** Mint shortened to three leading and four trailing characters. */
export function shortMint(mint: string): string {
  if (mint.length <= 10) return mint;
  return `${mint.slice(0, 3)}...${mint.slice(-4)}`;
}

export type TelemetryStatusEntry = {
  ok: boolean;
  httpStatus: number | null;
  reason?: string | null;
};

/** Numeric HTTP status when present. OK when the call succeeded without one. Otherwise the reason. */
export function telemetryStatusLabel(entry: TelemetryStatusEntry): string {
  if (typeof entry.httpStatus === "number" && Number.isFinite(entry.httpStatus)) return String(entry.httpStatus);
  if (entry.ok === true) return "OK";
  if (typeof entry.reason === "string" && entry.reason.length > 0) return entry.reason;
  return "n/a";
}
