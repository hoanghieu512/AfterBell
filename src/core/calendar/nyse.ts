// Source: https://www.nyse.com/markets/hours-calendars (verify before release)

export const NYSE_CALENDAR_COVERAGE = { from: "2026-01-01", to: "2027-12-31" } as const;

export const NYSE_HOLIDAYS: Record<string, string> = {
  "2026-01-01": "New Year's Day",
  "2026-01-19": "Martin Luther King Jr. Day",
  "2026-02-16": "Washington's Birthday",
  "2026-04-03": "Good Friday",
  "2026-05-25": "Memorial Day",
  "2026-06-19": "Juneteenth",
  "2026-07-03": "Independence Day (observed)",
  "2026-09-07": "Labor Day",
  "2026-11-26": "Thanksgiving Day",
  "2026-12-25": "Christmas Day",
  "2027-01-01": "New Year's Day",
  "2027-01-18": "Martin Luther King Jr. Day",
  "2027-02-15": "Washington's Birthday",
  "2027-03-26": "Good Friday",
  "2027-05-31": "Memorial Day",
  "2027-06-18": "Juneteenth (observed)",
  "2027-07-05": "Independence Day (observed)",
  "2027-09-06": "Labor Day",
  "2027-11-25": "Thanksgiving Day",
  "2027-12-24": "Christmas Day (observed)",
};

export const NYSE_EARLY_CLOSES: Record<string, string> = {
  "2026-11-27": "Day after Thanksgiving",
  "2026-12-24": "Christmas Eve",
  "2027-11-26": "Day after Thanksgiving",
};

/** True when the YYYY-MM-DD date is listed in NYSE_HOLIDAYS. */
export function isHoliday(date: string): boolean {
  return Object.prototype.hasOwnProperty.call(NYSE_HOLIDAYS, date);
}

/** True when the YYYY-MM-DD date is listed in NYSE_EARLY_CLOSES. */
export function isEarlyClose(date: string): boolean {
  return Object.prototype.hasOwnProperty.call(NYSE_EARLY_CLOSES, date);
}

/** True when the YYYY-MM-DD date lies within NYSE_CALENDAR_COVERAGE, bounds inclusive. */
export function isCovered(date: string): boolean {
  return date >= NYSE_CALENDAR_COVERAGE.from && date <= NYSE_CALENDAR_COVERAGE.to;
}
