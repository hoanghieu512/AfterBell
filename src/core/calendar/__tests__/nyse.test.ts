import { describe, expect, it } from "vitest";
import { isCovered, isEarlyClose, isHoliday, NYSE_CALENDAR_COVERAGE } from "../nyse";

describe("nyse calendar", () => {
  it("exposes the coverage window", () => {
    expect(NYSE_CALENDAR_COVERAGE).toEqual({ from: "2026-01-01", to: "2027-12-31" });
  });

  it("recognises holidays", () => {
    expect(isHoliday("2026-12-25")).toBe(true);
    expect(isHoliday("2027-03-26")).toBe(true);
    expect(isHoliday("2026-12-24")).toBe(false);
    expect(isHoliday("toString")).toBe(false);
  });

  it("recognises early closes", () => {
    expect(isEarlyClose("2026-11-27")).toBe(true);
    expect(isEarlyClose("2027-11-26")).toBe(true);
    expect(isEarlyClose("2026-11-26")).toBe(false);
  });

  it("checks coverage bounds inclusively", () => {
    expect(isCovered("2026-01-01")).toBe(true);
    expect(isCovered("2027-12-31")).toBe(true);
    expect(isCovered("2025-12-31")).toBe(false);
    expect(isCovered("2028-01-01")).toBe(false);
  });
});
