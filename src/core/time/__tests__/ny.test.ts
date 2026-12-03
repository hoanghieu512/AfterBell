import { describe, expect, it } from "vitest";
import { nyWallTimeToInstant, toNyParts } from "../ny";

describe("nyWallTimeToInstant", () => {
  it("converts 09:30 on an EDT day", () => {
    expect(nyWallTimeToInstant("2026-03-09", 9, 30).toISOString()).toBe("2026-03-09T13:30:00.000Z");
  });

  it("converts 09:30 on an EST day", () => {
    expect(nyWallTimeToInstant("2026-03-06", 9, 30).toISOString()).toBe("2026-03-06T14:30:00.000Z");
  });

  it("converts 20:00 on the fall-back day", () => {
    expect(nyWallTimeToInstant("2026-11-01", 20, 0).toISOString()).toBe("2026-11-02T01:00:00.000Z");
  });

  it("converts 04:00 on the spring-forward day", () => {
    expect(nyWallTimeToInstant("2026-03-08", 4, 0).toISOString()).toBe("2026-03-08T08:00:00.000Z");
  });
});

describe("toNyParts", () => {
  it("returns NY fields and weekday", () => {
    expect(toNyParts(new Date("2026-12-04T01:30:00Z"))).toEqual({
      date: "2026-12-03",
      hour: 20,
      minute: 30,
      second: 0,
      weekday: 4,
    });
  });

  it("returns hour 0 at NY midnight", () => {
    const p = toNyParts(new Date("2026-12-07T05:00:00Z"));
    expect(p.date).toBe("2026-12-07");
    expect(p.hour).toBe(0);
    expect(p.weekday).toBe(1);
  });
});
