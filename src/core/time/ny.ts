export type NyParts = {
  date: string;
  hour: number;
  minute: number;
  second: number;
  weekday: number;
};

const NY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function pad(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

/** Returns the New York wall-clock fields (date, time, weekday 0 = Sunday) for a valid instant. */
export function toNyParts(instant: Date): NyParts {
  const fields: Record<string, string> = {};
  for (const part of NY_FORMATTER.formatToParts(instant)) {
    fields[part.type] = part.value;
  }
  const year = Number(fields.year);
  const month = Number(fields.month);
  const day = Number(fields.day);
  return {
    date: `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`,
    hour: Number(fields.hour) % 24,
    minute: Number(fields.minute),
    second: Number(fields.second),
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
  };
}

/** Returns the wall-clock reading of an instant in New York, expressed as if it were UTC milliseconds. */
function nyWallAsUtcMs(instant: Date): number {
  const p = toNyParts(instant);
  const [y, m, d] = p.date.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d, p.hour, p.minute, p.second);
}

// Wall times inside the spring-forward gap (02:00 to 03:00) are not handled; this module never uses them.
/** Converts a New York wall-clock time on a YYYY-MM-DD date to a UTC instant using the zone rules in effect that day. */
export function nyWallTimeToInstant(date: string, hour: number, minute: number): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const wallMs = Date.UTC(y, m - 1, d, hour, minute, 0);
  // Derive the zone offset from the platform tz database, never from a constant.
  const firstOffset = nyWallAsUtcMs(new Date(wallMs)) - wallMs;
  let result = wallMs - firstOffset;
  const secondOffset = nyWallAsUtcMs(new Date(result)) - result;
  if (secondOffset !== firstOffset) {
    result = wallMs - secondOffset;
  }
  return new Date(result);
}
