import { describe, expect, it } from "vitest";
import { ageSeconds, formatThresholdPct, formatUsdCompact, premiumPct, volumeLiquidityRatio } from "../calculations";

describe("formatUsdCompact", () => {
  it("formats values below 1000 as rounded dollars", () => {
    expect(formatUsdCompact(0)).toBe("$0");
    expect(formatUsdCompact(2)).toBe("$2");
    expect(formatUsdCompact(950)).toBe("$950");
    expect(formatUsdCompact(949.6)).toBe("$950");
  });
  it("formats thousands with one decimal and drops a trailing .0", () => {
    expect(formatUsdCompact(21_105)).toBe("$21.1K");
    expect(formatUsdCompact(50_000)).toBe("$50K");
    expect(formatUsdCompact(250_000)).toBe("$250K");
    expect(formatUsdCompact(10_000)).toBe("$10K");
    expect(formatUsdCompact(1_000)).toBe("$1K");
    expect(formatUsdCompact(999_900)).toBe("$999.9K");
  });
  it("formats millions with two decimals", () => {
    expect(formatUsdCompact(2_540_000)).toBe("$2.54M");
    expect(formatUsdCompact(1_000_000)).toBe("$1.00M");
  });
  it("formats billions with two decimals", () => {
    expect(formatUsdCompact(1_000_000_000)).toBe("$1.00B");
    expect(formatUsdCompact(12_345_000_000)).toBe("$12.35B");
  });
  it("moves values that round up into the next unit", () => {
    expect(formatUsdCompact(999.6)).toBe("$1K");
    expect(formatUsdCompact(999_999)).toBe("$1.00M");
    expect(formatUsdCompact(999_999_999)).toBe("$1.00B");
  });
  it("returns N/A for negative or non-finite input", () => {
    expect(formatUsdCompact(-1)).toBe("N/A");
    expect(formatUsdCompact(Number.NaN)).toBe("N/A");
    expect(formatUsdCompact(Number.POSITIVE_INFINITY)).toBe("N/A");
  });
});

describe("formatThresholdPct", () => {
  it("removes trailing zeros and keeps up to two decimals", () => {
    expect(formatThresholdPct(3)).toBe("3");
    expect(formatThresholdPct(1.5)).toBe("1.5");
    expect(formatThresholdPct(0.25)).toBe("0.25");
    expect(formatThresholdPct(1.0)).toBe("1");
    expect(formatThresholdPct(0.125)).toBe("0.13");
  });
});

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
