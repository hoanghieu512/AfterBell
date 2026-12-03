import { describe, expect, it } from "vitest";
import { ageSeconds, premiumPct, volumeLiquidityRatio } from "../calculations";

describe("premiumPct", () => {
  it("returns a positive premium", () => {
    expect(premiumPct(101, 100)).toBeCloseTo(1, 10);
  });
  it("returns a negative discount", () => {
    expect(premiumPct(98, 100)).toBeCloseTo(-2, 10);
  });
  it("returns null for a null on-chain price", () => {
    expect(premiumPct(null, 100)).toBeNull();
  });
  it("returns null for a null reference", () => {
    expect(premiumPct(100, null)).toBeNull();
  });
  it("returns null for zero inputs", () => {
    expect(premiumPct(0, 100)).toBeNull();
    expect(premiumPct(100, 0)).toBeNull();
  });
  it("returns null for negative inputs", () => {
    expect(premiumPct(-1, 100)).toBeNull();
    expect(premiumPct(100, -1)).toBeNull();
  });
  it("returns null for NaN inputs", () => {
    expect(premiumPct(Number.NaN, 100)).toBeNull();
    expect(premiumPct(100, Number.NaN)).toBeNull();
  });
  it("returns null for Infinity inputs", () => {
    expect(premiumPct(Number.POSITIVE_INFINITY, 100)).toBeNull();
    expect(premiumPct(100, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("volumeLiquidityRatio", () => {
  it("returns volume divided by liquidity", () => {
    expect(volumeLiquidityRatio(50_000, 200_000)).toBe(0.25);
  });
  it("returns null for zero liquidity", () => {
    expect(volumeLiquidityRatio(100, 0)).toBeNull();
  });
  it("returns null for negative volume", () => {
    expect(volumeLiquidityRatio(-1, 100)).toBeNull();
  });
  it("returns null for null or non-finite inputs", () => {
    expect(volumeLiquidityRatio(null, 100)).toBeNull();
    expect(volumeLiquidityRatio(100, null)).toBeNull();
    expect(volumeLiquidityRatio(Number.NaN, 100)).toBeNull();
    expect(volumeLiquidityRatio(100, Number.POSITIVE_INFINITY)).toBeNull();
  });
  it("accepts zero volume", () => {
    expect(volumeLiquidityRatio(0, 100)).toBe(0);
  });
});

describe("ageSeconds", () => {
  const now = new Date("2026-06-10T15:00:00Z");
  it("returns the age in seconds", () => {
    expect(ageSeconds("2026-06-10T14:58:30Z", now)).toBe(90);
  });
  it("returns null for a null timestamp", () => {
    expect(ageSeconds(null, now)).toBeNull();
  });
  it("returns null for a garbage string", () => {
    expect(ageSeconds("not a date", now)).toBeNull();
  });
  it("clamps a future timestamp to 0", () => {
    expect(ageSeconds("2026-06-10T15:10:00Z", now)).toBe(0);
  });
});
