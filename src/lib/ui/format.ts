const ET_CLOCK = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const ET_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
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
  alert: number;
  watch: number;
  staleOrInsufficient: number;
};

export type HeadlineRow = {
  listing: { tokenSymbol: string };
  report: {
    premiumPct: number | null;
    riskState: string;
    signals?: readonly { code: string }[] | null;
  };
};

export type HeadlineSession = {
  phase: string;
  lastRegularClose: string | null;
};

export type StaleState = {
  stale: boolean;
  reason: "error" | "age" | null;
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

type EtDay = { weekday: string; key: string };

function etDay(date: Date): EtDay | null {
  if (Number.isNaN(date.getTime())) return null;
  const fields: Record<string, string> = {};
  for (const part of ET_DAY.formatToParts(date)) {
    if (part.type === "weekday" || part.type === "year" || part.type === "month" || part.type === "day") {
      fields[part.type] = part.value;
    }
  }
  const weekday = fields.weekday;
  const year = fields.year;
  const month = fields.month;
  const day = fields.day;
  if (weekday === undefined || year === undefined || month === undefined || day === undefined) return null;
  return { weekday, key: `${year}-${month}-${day}` };
}

function etWeekdayName(iso: string | null): string | null {
  if (iso === null) return null;
  const day = etDay(new Date(iso));
  return day === null ? null : day.weekday;
}

/** Short weekday of an instant when its New York calendar date differs from `now`. */
function etWeekdayIfDifferent(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const source = etDay(new Date(iso));
  const current = etDay(now);
  if (source === null || current === null || source.key === current.key) return null;
  return source.weekday;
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

const UTC_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** UTC date and minute as `09 Dec 13:00 UTC`. Null and invalid instants are N/A. */
export function formatUtcShort(iso: string | null): string {
  if (iso === null) return "N/A";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "N/A";
  const month = UTC_MONTHS[date.getUTCMonth()];
  if (month === undefined) return "N/A";
  return `${pad2(date.getUTCDate())} ${month} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())} UTC`;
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

/** Elapsed time: minutes under an hour, hours and minutes under 48 hours, then days and hours. */
export function formatSince(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0m";
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(ms / 3_600_000);
  if (totalHours < 48) return `${totalHours}h ${pad2(totalMinutes % 60)}m`;
  const days = Math.floor(totalHours / 24);
  return `${days}d ${totalHours % 24}h`;
}

/** Human phase name for the command bar badge and the next-transition text. */
export function phaseLabel(phase: string): string {
  if (phase === "PRE_MARKET") return "PRE-MARKET";
  if (phase === "REGULAR") return "REGULAR";
  if (phase === "AFTER_HOURS") return "AFTER-HOURS";
  if (phase === "OVERNIGHT_CLOSED") return "OVERNIGHT";
  if (phase === "WEEKEND") return "WEEKEND";
  if (phase === "MARKET_HOLIDAY") return "HOLIDAY";
  return "UNKNOWN";
}

/** Human price-type name for the detail panel. Unknown types read as unavailable. */
export function priceTypeLabel(t: string): string {
  if (t === "LIVE_TRADFI") return "Live TradFi";
  if (t === "LAST_OFFICIAL_CLOSE") return "Last official close";
  if (t === "TOKENIZED_AGGREGATE") return "Tokenized aggregate";
  if (t === "ONCHAIN_TOKEN_PRICE") return "On-chain token price";
  return "Unavailable";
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

/** Wait after a transition instant before refetching, so the server has crossed it. */
export const TRANSITION_REFRESH_GRACE_MS = 1_500;

/** Transitions further away than this are left to the regular poll. */
export const TRANSITION_REFRESH_MAX_AHEAD_MS = 86_400_000;

/**
 * Delay in milliseconds until `TRANSITION_REFRESH_GRACE_MS` after the transition instant.
 * Null when there is no usable instant, when it passed more than the grace ago, or when it is
 * more than 24 hours ahead. The regular poll covers those cases.
 */
export function transitionRefreshDelayMs(nextAtIso: string | null, nowMs: number): number | null {
  if (nextAtIso === null || !Number.isFinite(nowMs)) return null;
  const at = Date.parse(nextAtIso);
  if (Number.isNaN(at)) return null;
  const untilTransition = at - nowMs;
  if (untilTransition > TRANSITION_REFRESH_MAX_AHEAD_MS) return null;
  const delay = untilTransition + TRANSITION_REFRESH_GRACE_MS;
  if (delay < 0) return null;
  return delay;
}

/** Command bar text for the next phase change. Once the instant has passed it waits for fresh data. */
export function nextPhaseText(nextPhase: string | null, nextAtIso: string | null, nowMs: number): string {
  if (nextPhase === null || nextAtIso === null || !Number.isFinite(nowMs)) return "next: n/a";
  const at = Date.parse(nextAtIso);
  if (Number.isNaN(at)) return "next: n/a";
  const label = phaseLabel(nextPhase);
  const remaining = at - nowMs;
  if (remaining <= 0) return `${label} now \u00B7 updating`;
  return `next: ${label} in ${formatCountdown(remaining)}`;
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

function lastCloseClock(sourceTimestamp: string | null, now: Date): string {
  const clock = formatEt(sourceTimestamp);
  const weekday = etWeekdayIfDifferent(sourceTimestamp, now);
  if (weekday === null) return clock;
  return `${weekday} ${clock}`;
}

/** Reference sub-label for the radar. Aggregate and unavailable prices have no clock time. */
export function referenceLabel(priceType: string, sourceTimestamp: string | null, now: Date): string {
  if (priceType === "LIVE_TRADFI") return `Live \u00B7 ${formatEt(sourceTimestamp)}`;
  if (priceType === "LAST_OFFICIAL_CLOSE") return `Last Close \u00B7 ${lastCloseClock(sourceTimestamp, now)}`;
  if (priceType === "TOKENIZED_AGGREGATE") return "Tokenized aggregate";
  return "Unavailable";
}

/** Reference clock for the detail panel. Last official close adds the weekday on a different ET date. */
export function referenceClock(priceType: string, sourceTimestamp: string | null, now: Date): string {
  if (priceType === "LAST_OFFICIAL_CLOSE") return lastCloseClock(sourceTimestamp, now);
  return formatEt(sourceTimestamp);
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
  return "Large share of the largest pool's liquidity";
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

/** Overview counts. Alert and watch follow riskState. Stale can overlap either. */
export function countOverview(rows: readonly CountableRow[]): OverviewCounts {
  let alert = 0;
  let watch = 0;
  let staleOrInsufficient = 0;
  for (const row of rows) {
    const state = row.report.riskState;
    const signals = row.report.signals ?? [];
    if (state === "ALERT") alert += 1;
    if (state === "WATCH") watch += 1;
    const staleSignal = signals.some((signal) => STALE_OR_INSUFFICIENT.has(signal.code));
    if (state === "INSUFFICIENT_DATA" || staleSignal) staleOrInsufficient += 1;
  }
  return { monitored: rows.length, alert, watch, staleOrInsufficient };
}

function isPremiumSignal(code: string): boolean {
  return code === "PREMIUM" || code === "DISCOUNT";
}

function sessionSentence(session: HeadlineSession, now: Date): string {
  if (session.phase === "REGULAR") return "NYSE open.";
  if (session.lastRegularClose === null) return "NYSE closed.";
  const then = Date.parse(session.lastRegularClose);
  const elapsed = Number.isNaN(then) || Number.isNaN(now.getTime()) ? Number.NaN : now.getTime() - then;
  return `NYSE closed ${formatSince(elapsed)} ago.`;
}

function basisPhrase(session: HeadlineSession): string {
  if (session.phase === "REGULAR") return "live prices";
  const weekday = etWeekdayName(session.lastRegularClose);
  if (weekday === null) return "the close";
  return `the ${weekday} close`;
}

function largestFlagged(rows: readonly HeadlineRow[]): { count: number; largest: HeadlineRow | null } {
  let count = 0;
  let largest: HeadlineRow | null = null;
  let largestAbs = 0;
  let largestHasPremium = false;
  for (const row of rows) {
    const signals = row.report.signals ?? [];
    if (!signals.some((signal) => isPremiumSignal(signal.code))) continue;
    count += 1;
    const premium = row.report.premiumPct;
    const abs = premium !== null && Number.isFinite(premium) ? Math.abs(premium) : null;
    if (largest === null) {
      largest = row;
      if (abs !== null) {
        largestAbs = abs;
        largestHasPremium = true;
      }
      continue;
    }
    if (abs === null) continue;
    if (!largestHasPremium || abs > largestAbs) {
      largest = row;
      largestAbs = abs;
      largestHasPremium = true;
    }
  }
  return { count, largest };
}

/** One-line market summary: session age, premium threshold, then insufficient-data count. */
export function headlineFor(rows: readonly HeadlineRow[], session: HeadlineSession, now: Date): string {
  const basis = basisPhrase(session);
  const { count, largest } = largestFlagged(rows);
  let comparable = 0;
  let insufficient = 0;
  for (const row of rows) {
    if (isFiniteNumber(row.report.premiumPct)) comparable += 1;
    if (row.report.riskState === "INSUFFICIENT_DATA") insufficient += 1;
  }
  const notComparable = rows.length - comparable;
  let comparison: string;
  if (count > 0 && largest !== null) {
    comparison = `${count} of ${rows.length} tokens trade beyond the premium threshold vs ${basis}; largest ${largest.listing.tokenSymbol} ${formatSignedPct(largest.report.premiumPct)}.`;
  } else if (comparable === 0) {
    comparison = `No premium comparison is available vs ${basis}.`;
  } else if (notComparable > 0) {
    comparison = `${comparable} of ${rows.length} tokens are within the premium threshold vs ${basis}.`;
  } else {
    comparison = `All ${rows.length} tokens are within the premium threshold vs ${basis}.`;
  }
  let suffix = "";
  if (notComparable > 0) suffix = ` ${notComparable} without a valid comparison.`;
  else if (insufficient > 0) suffix = ` ${insufficient} with insufficient data.`;
  return `${sessionSentence(session, now)} ${comparison}${suffix}`;
}

/** Dashboard headline. Replay names `evaluatedAt`, then the summary for the evaluated session. */
export function displayHeadline(
  rows: readonly HeadlineRow[],
  evaluatedSession: HeadlineSession,
  evalNow: Date,
  replay: { capturedAt: string } | null,
  evaluatedAt: string,
): string {
  const body = headlineFor(rows, evaluatedSession, evalNow);
  if (replay === null) return body;
  return `Replay as of ${formatUtcShort(evaluatedAt)}: ${body}`;
}

/** Stale when the refresh failed, or when the last good payload is older than two poll intervals. */
export function staleState(lastOkAt: string | null, error: string | null, now: Date, pollMs: number): StaleState {
  if (error !== null) return { stale: true, reason: "error" };
  if (lastOkAt === null || !Number.isFinite(pollMs)) return { stale: false, reason: null };
  const then = Date.parse(lastOkAt);
  if (Number.isNaN(then) || Number.isNaN(now.getTime())) return { stale: false, reason: null };
  if (now.getTime() - then > 2 * pollMs) return { stale: true, reason: "age" };
  return { stale: false, reason: null };
}

/** LIVE unless any CoinMarketCap entry was served from a recorded snapshot. */
export function dataModeOf(telemetry: readonly TelemetryModeEntry[]): "LIVE" | "RECORDED_SNAPSHOT" {
  for (const entry of telemetry) {
    if (entry.provider === "CoinMarketCap" && entry.dataMode === "RECORDED_SNAPSHOT") return "RECORDED_SNAPSHOT";
  }
  return "LIVE";
}

/** Sum of finite non-negative 24h volumes. Null when no pool contributes a usable figure. */
export function totalVolume24h(pools: readonly { volume24hUsd: number | null }[]): number | null {
  let sum = 0;
  let any = false;
  for (const pool of pools) {
    const volume = pool.volume24hUsd;
    if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0) continue;
    sum += volume;
    any = true;
  }
  return any ? sum : null;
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
