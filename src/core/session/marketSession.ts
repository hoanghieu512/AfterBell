import { isCovered, isEarlyClose, isHoliday } from "../calendar/nyse";
import { nyWallTimeToInstant, toNyParts } from "../time/ny";

export type SessionPhase =
  | "PRE_MARKET"
  | "REGULAR"
  | "AFTER_HOURS"
  | "OVERNIGHT_CLOSED"
  | "WEEKEND"
  | "MARKET_HOLIDAY"
  | "UNKNOWN";

export type DayType = "TRADING_DAY" | "EARLY_CLOSE" | "HOLIDAY" | "WEEKEND" | "UNKNOWN";

export type ReferencePolicy = "LIVE_TRADFI" | "LAST_OFFICIAL_CLOSE" | "UNKNOWN";

export type MarketSession = {
  phase: SessionPhase;
  dayType: DayType;
  nyDate: string;
  nyTime: string;
  nextTransition: { phase: SessionPhase; at: Date } | null;
  nextRegularOpen: Date | null;
  lastRegularClose: Date | null;
  referencePolicy: ReferencePolicy;
};

type Segment = { startMinute: number; phase: SessionPhase };

const MAX_SCAN_DAYS = 14;
const OPEN_MINUTE = 9 * 60 + 30;

/** Returns the YYYY-MM-DD date that is `days` calendar days away from the given date. */
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  const yy = String(shifted.getUTCFullYear()).padStart(4, "0");
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** Classifies a NY calendar date: UNKNOWN outside coverage, then weekend, holiday, early close, else trading day. */
function dayTypeOf(date: string, weekday: number): DayType {
  if (!isCovered(date)) return "UNKNOWN";
  if (weekday === 0 || weekday === 6) return "WEEKEND";
  if (isHoliday(date)) return "HOLIDAY";
  if (isEarlyClose(date)) return "EARLY_CLOSE";
  return "TRADING_DAY";
}

/** Returns the weekday (0 = Sunday) of a YYYY-MM-DD calendar date. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Returns the ordered phase segments of one day, each starting at a minute of the NY wall clock. */
function segmentsFor(dayType: DayType): Segment[] {
  switch (dayType) {
    case "WEEKEND":
      return [{ startMinute: 0, phase: "WEEKEND" }];
    case "HOLIDAY":
      return [{ startMinute: 0, phase: "MARKET_HOLIDAY" }];
    case "TRADING_DAY":
    case "EARLY_CLOSE": {
      const closeMinute = dayType === "EARLY_CLOSE" ? 13 * 60 : 16 * 60;
      const afterEndMinute = dayType === "EARLY_CLOSE" ? 17 * 60 : 20 * 60;
      return [
        { startMinute: 0, phase: "OVERNIGHT_CLOSED" },
        { startMinute: 4 * 60, phase: "PRE_MARKET" },
        { startMinute: OPEN_MINUTE, phase: "REGULAR" },
        { startMinute: closeMinute, phase: "AFTER_HOURS" },
        { startMinute: afterEndMinute, phase: "OVERNIGHT_CLOSED" },
      ];
    }
    default:
      return [];
  }
}

/** Returns the instant of a minute-of-day on a NY date. */
function instantAt(date: string, minuteOfDay: number): Date {
  return nyWallTimeToInstant(date, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
}

/** Returns the regular close minute of a trading day type (16:00, or 13:00 on early-close days). */
function closeMinuteOf(dayType: DayType): number {
  return dayType === "EARLY_CLOSE" ? 13 * 60 : 16 * 60;
}

/** Returns the first instant after `now` where the phase differs from `phase`, or null when coverage ends first. */
function findNextTransition(
  now: Date,
  startDate: string,
  phase: SessionPhase,
): { phase: SessionPhase; at: Date } | null {
  for (let offset = 0; offset <= MAX_SCAN_DAYS; offset++) {
    const date = addDays(startDate, offset);
    if (!isCovered(date)) return null;
    const dayType = dayTypeOf(date, weekdayOf(date));
    for (const segment of segmentsFor(dayType)) {
      const at = instantAt(date, segment.startMinute);
      if (at.getTime() > now.getTime() && segment.phase !== phase) {
        return { phase: segment.phase, at };
      }
    }
  }
  return null;
}

/** Returns the first 09:30 open strictly after `now` on a trading day, or null when coverage ends first. */
function findNextRegularOpen(now: Date, startDate: string): Date | null {
  for (let offset = 0; offset <= MAX_SCAN_DAYS; offset++) {
    const date = addDays(startDate, offset);
    if (!isCovered(date)) return null;
    const dayType = dayTypeOf(date, weekdayOf(date));
    if (dayType !== "TRADING_DAY" && dayType !== "EARLY_CLOSE") continue;
    const open = instantAt(date, OPEN_MINUTE);
    if (open.getTime() > now.getTime()) return open;
  }
  return null;
}

/** Returns the latest regular close at or before `now`, or null when coverage begins first. */
function findLastRegularClose(now: Date, startDate: string): Date | null {
  for (let offset = 0; offset <= MAX_SCAN_DAYS; offset++) {
    const date = addDays(startDate, -offset);
    if (!isCovered(date)) return null;
    const dayType = dayTypeOf(date, weekdayOf(date));
    if (dayType !== "TRADING_DAY" && dayType !== "EARLY_CLOSE") continue;
    const close = instantAt(date, closeMinuteOf(dayType));
    if (close.getTime() <= now.getTime()) return close;
  }
  return null;
}

/** Returns the NYSE session state at an instant using New York wall-clock phases, start inclusive and end exclusive. */
export function getMarketSession(now: Date): MarketSession {
  const unknown: MarketSession = {
    phase: "UNKNOWN",
    dayType: "UNKNOWN",
    nyDate: "",
    nyTime: "",
    nextTransition: null,
    nextRegularOpen: null,
    lastRegularClose: null,
    referencePolicy: "UNKNOWN",
  };
  if (Number.isNaN(now.getTime())) return unknown;

  const parts = toNyParts(now);
  const pad2 = (n: number): string => String(n).padStart(2, "0");
  const nyTime = `${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
  const dayType = dayTypeOf(parts.date, parts.weekday);
  if (dayType === "UNKNOWN") return { ...unknown, nyDate: parts.date, nyTime };

  const minuteOfDay = parts.hour * 60 + parts.minute;
  let phase: SessionPhase = "UNKNOWN";
  for (const segment of segmentsFor(dayType)) {
    if (segment.startMinute <= minuteOfDay) phase = segment.phase;
  }

  return {
    phase,
    dayType,
    nyDate: parts.date,
    nyTime,
    nextTransition: findNextTransition(now, parts.date, phase),
    nextRegularOpen: findNextRegularOpen(now, parts.date),
    lastRegularClose: findLastRegularClose(now, parts.date),
    referencePolicy: phase === "REGULAR" ? "LIVE_TRADFI" : "LAST_OFFICIAL_CLOSE",
  };
}
