import { describe, expect, it } from "vitest";
import sample from "./fixtures/assets-sample.json";
import {
  advanceNyClock,
  countOverview,
  dataModeOf,
  displayHeadline,
  firstReportedPool,
  formatAge,
  formatCompactUsd,
  formatCountdown,
  formatEt,
  formatEtHms,
  formatSignedPct,
  formatSince,
  formatUsdPrice,
  formatUtcShort,
  headlineFor,
  indicativeLiquidityLabel,
  indicativeLiquidityShare,
  nextPhaseText,
  phaseLabel,
  priceTypeLabel,
  referenceClock,
  referenceLabel,
  shortMint,
  sortRows,
  staleState,
  telemetryStatusLabel,
  totalVolume24h,
  transitionRefreshDelayMs,
} from "../format";

const DOT = "\u00B7";
const NOW = new Date("2026-12-03T12:00:00.000Z");

function row(id: string, riskState: string, premiumPct: number | null, signals: string[] = []) {
  return {
    id,
    report: {
      riskState,
      premiumPct,
      signals: signals.map((code) => ({ code })),
    },
  };
}

describe("formatUsdPrice", () => {
  it("prints two decimals with a dollar sign", () => {
    expect(formatUsdPrice(345.5)).toBe("$345.50");
    expect(formatUsdPrice(345.986)).toBe("$345.99");
    expect(formatUsdPrice(0)).toBe("$0.00");
    expect(formatUsdPrice(-1.2)).toBe("-$1.20");
  });

  it("returns N/A for null and non-finite values", () => {
    expect(formatUsdPrice(null)).toBe("N/A");
    expect(formatUsdPrice(Number.NaN)).toBe("N/A");
    expect(formatUsdPrice(Number.POSITIVE_INFINITY)).toBe("N/A");
  });
});

describe("formatCompactUsd", () => {
  it("matches the compact examples", () => {
    expect(formatCompactUsd(950)).toBe("$950");
    expect(formatCompactUsd(12_300)).toBe("$12.3K");
    expect(formatCompactUsd(308_900)).toBe("$308.9K");
    expect(formatCompactUsd(2_540_000)).toBe("$2.54M");
    expect(formatCompactUsd(1_200_000_000)).toBe("$1.20B");
  });

  it("rounds the sample pool sizes", () => {
    expect(formatCompactUsd(308_955.3167945113)).toBe("$309.0K");
    expect(formatCompactUsd(2_538_759.166391436)).toBe("$2.54M");
  });

  it("uses a suffix at the unit boundaries", () => {
    expect(formatCompactUsd(0)).toBe("$0");
    expect(formatCompactUsd(999.6)).toBe("$1.0K");
    expect(formatCompactUsd(1_000)).toBe("$1.0K");
    expect(formatCompactUsd(999_999)).toBe("$1.00M");
    expect(formatCompactUsd(1_000_000)).toBe("$1.00M");
    expect(formatCompactUsd(1_000_000_000)).toBe("$1.00B");
  });

  it("returns N/A for null, non-finite, and negative values", () => {
    expect(formatCompactUsd(null)).toBe("N/A");
    expect(formatCompactUsd(Number.NaN)).toBe("N/A");
    expect(formatCompactUsd(Number.POSITIVE_INFINITY)).toBe("N/A");
    expect(formatCompactUsd(-1)).toBe("N/A");
    expect(formatCompactUsd(-0.01)).toBe("N/A");
  });
});

describe("formatSignedPct", () => {
  it("signs non-zero percents and leaves zero unsigned", () => {
    expect(formatSignedPct(0.14069055025425214)).toBe("+0.14%");
    expect(formatSignedPct(-1.2)).toBe("-1.20%");
    expect(formatSignedPct(0)).toBe("0.00%");
    expect(formatSignedPct(-0.001)).toBe("0.00%");
  });

  it("returns N/A for null and non-finite values", () => {
    expect(formatSignedPct(null)).toBe("N/A");
    expect(formatSignedPct(Number.NaN)).toBe("N/A");
  });
});

describe("formatEt", () => {
  it("formats New York wall time in winter and summer", () => {
    expect(formatEt("2026-12-03T16:21:11.000Z")).toBe("11:21 ET");
    expect(formatEt("2026-12-03T21:00:00.000Z")).toBe("16:00 ET");
    expect(formatEt("2026-06-15T14:00:00.000Z")).toBe("10:00 ET");
  });

  it("returns N/A for null and invalid instants", () => {
    expect(formatEt(null)).toBe("N/A");
    expect(formatEt("not-a-date")).toBe("N/A");
    expect(formatEt("")).toBe("N/A");
  });
});

describe("formatEtHms", () => {
  it("includes seconds", () => {
    expect(formatEtHms("2026-12-03T16:21:21.765Z")).toBe("11:21:21 ET");
  });

  it("returns N/A for null and invalid instants", () => {
    expect(formatEtHms(null)).toBe("N/A");
    expect(formatEtHms("not-a-date")).toBe("N/A");
  });
});

describe("formatUtcShort", () => {
  it("formats a UTC instant with a zero-padded day and clock", () => {
    expect(formatUtcShort("2026-12-09T13:00:00.000Z")).toBe("09 Dec 13:00 UTC");
    expect(formatUtcShort("2026-01-05T03:07:00.000Z")).toBe("05 Jan 03:07 UTC");
  });

  it("returns N/A for null and invalid instants", () => {
    expect(formatUtcShort(null)).toBe("N/A");
    expect(formatUtcShort("not-a-date")).toBe("N/A");
    expect(formatUtcShort("")).toBe("N/A");
  });
});

describe("formatAge", () => {
  it("uses the largest whole unit", () => {
    expect(formatAge("2026-12-03T11:59:48.000Z", NOW)).toBe("12s");
    expect(formatAge("2026-12-03T11:55:00.000Z", NOW)).toBe("5m");
    expect(formatAge("2026-12-03T09:00:00.000Z", NOW)).toBe("3h");
    expect(formatAge("2026-12-01T12:00:00.000Z", NOW)).toBe("2d");
  });

  it("switches units on exact boundaries", () => {
    expect(formatAge("2026-12-03T11:59:01.000Z", NOW)).toBe("59s");
    expect(formatAge("2026-12-03T11:59:00.000Z", NOW)).toBe("1m");
    expect(formatAge("2026-12-03T11:00:01.000Z", NOW)).toBe("59m");
    expect(formatAge("2026-12-03T11:00:00.000Z", NOW)).toBe("1h");
    expect(formatAge("2026-12-02T12:00:01.000Z", NOW)).toBe("23h");
    expect(formatAge("2026-12-02T12:00:00.000Z", NOW)).toBe("1d");
  });

  it("clamps the future to 0s and rejects invalid input", () => {
    expect(formatAge("2026-12-03T12:00:05.000Z", NOW)).toBe("0s");
    expect(formatAge(null, NOW)).toBe("N/A");
    expect(formatAge("nope", NOW)).toBe("N/A");
    expect(formatAge("", NOW)).toBe("N/A");
    expect(formatAge("2026-12-03T00:00:00.000Z", new Date(Number.NaN))).toBe("N/A");
  });

  it("ages a row from the evaluation clock, including 0s when the price matches it", () => {
    const evalNow = new Date("2026-12-09T13:00:00.000Z");
    expect(formatAge("2026-12-09T13:00:00.000Z", evalNow)).toBe("0s");
    expect(formatAge("2026-12-09T12:59:30.000Z", evalNow)).toBe("30s");
    expect(formatAge("2026-12-09T12:55:00.000Z", evalNow)).toBe("5m");
  });
});

describe("formatCountdown", () => {
  it("formats hours, minutes, and seconds", () => {
    expect(formatCountdown(3_725_000)).toBe("1h 02m 05s");
    expect(formatCountdown(249_000)).toBe("4m 09s");
    expect(formatCountdown(5_000)).toBe("5s");
    expect(formatCountdown(65_000)).toBe("1m 05s");
    expect(formatCountdown(90_000)).toBe("1m 30s");
    expect(formatCountdown(3_600_000)).toBe("1h 00m 00s");
  });

  it("returns 0s for zero, negative, and non-finite values", () => {
    expect(formatCountdown(0)).toBe("0s");
    expect(formatCountdown(-1)).toBe("0s");
    expect(formatCountdown(Number.NaN)).toBe("0s");
    expect(formatCountdown(Number.POSITIVE_INFINITY)).toBe("0s");
  });
});

describe("advanceNyClock", () => {
  it("ticks a session clock and wraps at midnight", () => {
    expect(advanceNyClock("11:21:21", 0)).toBe("11:21:21 ET");
    expect(advanceNyClock("11:21:21", 999)).toBe("11:21:21 ET");
    expect(advanceNyClock("11:21:21", 1_500)).toBe("11:21:22 ET");
    expect(advanceNyClock("23:59:58", 3_000)).toBe("00:00:01 ET");
  });

  it("rejects a bad reading and ignores backward elapsed time", () => {
    expect(advanceNyClock("bad", 0)).toBe("N/A");
    expect(advanceNyClock("24:00:00", 0)).toBe("N/A");
    expect(advanceNyClock("11:21:21", -5_000)).toBe("11:21:21 ET");
    expect(advanceNyClock("11:21:21", Number.NaN)).toBe("11:21:21 ET");
  });
});

describe("referenceLabel", () => {
  it("names the reference kind and the New York time", () => {
    expect(referenceLabel("LIVE_TRADFI", "2026-12-03T16:21:11.000Z", NOW)).toBe(`Live ${DOT} 11:21 ET`);
    expect(referenceLabel("LAST_OFFICIAL_CLOSE", "2026-12-03T21:00:00.000Z", NOW)).toBe(`Last Close ${DOT} 16:00 ET`);
    expect(referenceLabel("TOKENIZED_AGGREGATE", "2026-12-03T16:21:12.111Z", NOW)).toBe("Tokenized aggregate");
    expect(referenceLabel("UNAVAILABLE", null, NOW)).toBe("Unavailable");
  });

  it("keeps the kind when the timestamp is missing or the type is unknown", () => {
    expect(referenceLabel("LIVE_TRADFI", null, NOW)).toBe(`Live ${DOT} N/A`);
    expect(referenceLabel("LAST_OFFICIAL_CLOSE", "nope", NOW)).toBe(`Last Close ${DOT} N/A`);
    expect(referenceLabel("ONCHAIN_TOKEN_PRICE", "2026-12-03T16:21:11.000Z", NOW)).toBe("Unavailable");
  });

  it("adds the weekday when the last close is a previous New York date, including across midnight", () => {
    const close = "2026-12-03T21:00:00.000Z";
    const sameDay = new Date("2026-12-04T04:30:00.000Z");
    const afterMidnight = new Date("2026-12-04T05:01:00.000Z");
    const nextAfternoon = new Date("2026-12-04T16:00:00.000Z");
    expect(referenceLabel("LAST_OFFICIAL_CLOSE", close, sameDay)).toBe(`Last Close ${DOT} 16:00 ET`);
    expect(referenceLabel("LAST_OFFICIAL_CLOSE", close, afterMidnight)).toBe(`Last Close ${DOT} Thu 16:00 ET`);
    expect(referenceLabel("LAST_OFFICIAL_CLOSE", close, nextAfternoon)).toBe(`Last Close ${DOT} Thu 16:00 ET`);
    expect(referenceClock("LAST_OFFICIAL_CLOSE", close, sameDay)).toBe("16:00 ET");
    expect(referenceClock("LAST_OFFICIAL_CLOSE", close, afterMidnight)).toBe("Thu 16:00 ET");
    expect(referenceLabel("LIVE_TRADFI", "2026-12-03T16:21:11.000Z", nextAfternoon)).toBe(`Live ${DOT} 11:21 ET`);
    expect(referenceLabel("TOKENIZED_AGGREGATE", close, nextAfternoon)).toBe("Tokenized aggregate");
  });
});

describe("indicativeLiquidityShare", () => {
  it("returns the order as a percent of liquidity", () => {
    expect(indicativeLiquidityShare(1_000, 100_000)).toBe(1);
    expect(indicativeLiquidityShare(5_000, 100_000)).toBe(5);
    expect(indicativeLiquidityShare(2_500, 100_000)).toBe(2.5);
  });

  it("returns null when the ratio is not defined", () => {
    expect(indicativeLiquidityShare(5_000, null)).toBeNull();
    expect(indicativeLiquidityShare(5_000, 0)).toBeNull();
    expect(indicativeLiquidityShare(5_000, -10)).toBeNull();
    expect(indicativeLiquidityShare(0, 100)).toBeNull();
    expect(indicativeLiquidityShare(-1, 100)).toBeNull();
    expect(indicativeLiquidityShare(Number.NaN, 100)).toBeNull();
    expect(indicativeLiquidityShare(5_000, Number.NaN)).toBeNull();
    expect(indicativeLiquidityShare(Number.POSITIVE_INFINITY, 100)).toBeNull();
    expect(indicativeLiquidityShare(5_000, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("indicativeLiquidityLabel", () => {
  it("bands the share at 1 percent and 5 percent", () => {
    expect(indicativeLiquidityLabel(null)).toBe("No pool liquidity data");
    expect(indicativeLiquidityLabel(Number.NaN)).toBe("No pool liquidity data");
    expect(indicativeLiquidityLabel(0)).toBe("Small relative to the largest pool");
    expect(indicativeLiquidityLabel(0.99)).toBe("Small relative to the largest pool");
    expect(indicativeLiquidityLabel(1)).toBe("Material share of the largest pool");
    expect(indicativeLiquidityLabel(4.999)).toBe("Material share of the largest pool");
    expect(indicativeLiquidityLabel(5)).toBe("Large share of the largest pool's liquidity");
    expect(indicativeLiquidityLabel(12)).toBe("Large share of the largest pool's liquidity");
  });
});

describe("sortRows", () => {
  it("orders by risk, then absolute premium, and keeps ties in input order", () => {
    const rows = [
      row("c", "ALERT", 0.2),
      row("d", "ALERT", -0.2),
      row("f", "INSUFFICIENT_DATA", 5),
      row("h", "WATCH", 0.5),
      row("g", "WATCH", null),
      row("i", "NORMAL", 3),
      row("a", "NORMAL", 1.25),
      row("b", "NORMAL", -1.25),
      row("e", "NORMAL", null),
    ];
    expect(sortRows(rows).map((item) => item.id)).toEqual(["c", "d", "f", "h", "g", "i", "a", "b", "e"]);
  });

  it("does not mutate the input and puts null premiums last inside a risk band", () => {
    const rows = [row("first", "NORMAL", null), row("second", "NORMAL", 2), row("third", "NORMAL", -2)];
    expect(sortRows(rows).map((item) => item.id)).toEqual(["second", "third", "first"]);
    expect(rows.map((item) => item.id)).toEqual(["first", "second", "third"]);
  });

  it("treats a non-finite premium as missing", () => {
    const rows = [row("bad", "NORMAL", Number.NaN), row("ok", "NORMAL", 0.4)];
    expect(sortRows(rows).map((item) => item.id)).toEqual(["ok", "bad"]);
  });
});

describe("countOverview", () => {
  it("counts warnings and stale rows independently", () => {
    const rows = [
      row("n", "NORMAL", 0.1, []),
      row("w", "WATCH", 1, ["PREMIUM"]),
      row("a", "ALERT", 2, ["STALE_REFERENCE"]),
      row("i", "INSUFFICIENT_DATA", null, ["INSUFFICIENT_DATA"]),
      row("i2", "INSUFFICIENT_DATA", null, []),
      row("s", "NORMAL", null, ["STALE_ONCHAIN_DATA"]),
      row("w2", "WATCH", 0.2, ["LOW_ACTIVITY"]),
    ];
    expect(countOverview(rows)).toEqual({ monitored: 7, alert: 1, watch: 2, staleOrInsufficient: 4 });
  });
});

describe("dataModeOf", () => {
  it("uses CoinMarketCap entries only", () => {
    expect(dataModeOf([])).toBe("LIVE");
    expect(dataModeOf([{ provider: "CoinMarketCap", dataMode: null }])).toBe("LIVE");
    expect(
      dataModeOf([
        { provider: "Finnhub", dataMode: "RECORDED_SNAPSHOT" },
        { provider: "CoinMarketCap", dataMode: "LIVE" },
      ]),
    ).toBe("LIVE");
    expect(
      dataModeOf([
        { provider: "CoinMarketCap", dataMode: "LIVE" },
        { provider: "CoinMarketCap", dataMode: "RECORDED_SNAPSHOT" },
      ]),
    ).toBe("RECORDED_SNAPSHOT");
  });
});

describe("firstReportedPool", () => {
  it("keeps API order and skips null or non-finite liquidity", () => {
    expect(firstReportedPool([{ liquidityUsd: null }, { liquidityUsd: 5 }, { liquidityUsd: 9 }])).toEqual({
      liquidityUsd: 5,
    });
    expect(firstReportedPool([{ liquidityUsd: null }, { liquidityUsd: Number.NaN }, { liquidityUsd: 0 }])).toEqual({
      liquidityUsd: 0,
    });
    expect(firstReportedPool([{ liquidityUsd: null }])).toBeNull();
    expect(firstReportedPool([])).toBeNull();
  });
});

describe("shortMint", () => {
  it("keeps short mints and shortens the sample mint", () => {
    expect(shortMint("abc")).toBe("abc");
    expect(shortMint("1234567890")).toBe("1234567890");
    expect(shortMint("12345678901")).toBe("123...8901");
    expect(shortMint("XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp")).toBe("Xsb...JzJp");
  });
});

describe("assets sample", () => {
  it("sorts, counts, and classifies the recorded response", () => {
    const first = sample.rows[0];
    if (first === undefined) throw new Error("missing sample row");
    expect(sortRows(sample.rows).map((item) => item.listing.id)).toEqual(["NVDAon", "NVDAx", "AAPLx"]);
    expect(countOverview(sample.rows)).toEqual({ monitored: 3, alert: 1, watch: 0, staleOrInsufficient: 0 });
    expect(dataModeOf(sample.telemetry)).toBe("LIVE");
    expect(referenceLabel(first.report.referencePrice.priceType, first.report.referencePrice.sourceTimestamp, NOW)).toBe(
      `Live ${DOT} 11:21 ET`,
    );
    expect(formatSignedPct(first.report.premiumPct)).toBe("+0.14%");
    expect(shortMint(first.listing.contractAddress)).toBe("Xsb...JzJp");
    expect(formatEtHms(sample.generatedAt)).toBe("11:21:21 ET");
  });

  it("flips to a recorded snapshot when any CoinMarketCap entry is recorded", () => {
    const flipped = sample.telemetry.map((entry, index) =>
      index === 1 ? { ...entry, dataMode: "RECORDED_SNAPSHOT" } : entry,
    );
    expect(dataModeOf(flipped)).toBe("RECORDED_SNAPSHOT");
  });
});

describe("totalVolume24h", () => {
  it("sums finite non-negative volumes and ignores the rest", () => {
    expect(totalVolume24h([])).toBeNull();
    expect(totalVolume24h([{ volume24hUsd: null }, { volume24hUsd: Number.NaN }])).toBeNull();
    expect(totalVolume24h([{ volume24hUsd: -5 }, { volume24hUsd: Number.POSITIVE_INFINITY }])).toBeNull();
    expect(totalVolume24h([{ volume24hUsd: 0 }])).toBe(0);
    expect(
      totalVolume24h([
        { volume24hUsd: 1.5 },
        { volume24hUsd: 2.5 },
        { volume24hUsd: null },
        { volume24hUsd: -3 },
        { volume24hUsd: Number.NaN },
      ]),
    ).toBe(4);
  });
});

describe("staleState", () => {
  const pollMs = 60_000;

  it("is fresh at exactly two poll intervals and stale when older or when refresh failed", () => {
    expect(staleState("2026-12-03T11:59:00.000Z", null, NOW, pollMs)).toEqual({ stale: false, reason: null });
    expect(staleState("2026-12-03T11:58:00.000Z", null, NOW, pollMs)).toEqual({ stale: false, reason: null });
    expect(staleState("2026-12-03T11:57:59.000Z", null, NOW, pollMs)).toEqual({ stale: true, reason: "age" });
    expect(staleState("2026-12-03T11:59:30.000Z", "assets: HTTP 500", NOW, pollMs)).toEqual({
      stale: true,
      reason: "error",
    });
    expect(staleState(null, null, NOW, pollMs)).toEqual({ stale: false, reason: null });
    expect(staleState(null, "assets: HTTP 500", NOW, pollMs)).toEqual({ stale: true, reason: "error" });
    expect(staleState("nope", null, NOW, pollMs)).toEqual({ stale: false, reason: null });
  });
});

describe("phaseLabel", () => {
  it("maps each session phase and treats anything else as unknown", () => {
    expect(phaseLabel("PRE_MARKET")).toBe("PRE-MARKET");
    expect(phaseLabel("REGULAR")).toBe("REGULAR");
    expect(phaseLabel("AFTER_HOURS")).toBe("AFTER-HOURS");
    expect(phaseLabel("OVERNIGHT_CLOSED")).toBe("OVERNIGHT");
    expect(phaseLabel("WEEKEND")).toBe("WEEKEND");
    expect(phaseLabel("MARKET_HOLIDAY")).toBe("HOLIDAY");
    expect(phaseLabel("LUNCH")).toBe("UNKNOWN");
    expect(phaseLabel("")).toBe("UNKNOWN");
  });
});

describe("priceTypeLabel", () => {
  it("names each price type and treats anything else as unavailable", () => {
    expect(priceTypeLabel("LIVE_TRADFI")).toBe("Live TradFi");
    expect(priceTypeLabel("LAST_OFFICIAL_CLOSE")).toBe("Last official close");
    expect(priceTypeLabel("TOKENIZED_AGGREGATE")).toBe("Tokenized aggregate");
    expect(priceTypeLabel("ONCHAIN_TOKEN_PRICE")).toBe("On-chain token price");
    expect(priceTypeLabel("UNAVAILABLE")).toBe("Unavailable");
    expect(priceTypeLabel("OTHER")).toBe("Unavailable");
  });
});

describe("formatSince", () => {
  it("uses minutes, then hours and minutes, then days and hours", () => {
    expect(formatSince(37 * 60_000)).toBe("37m");
    expect(formatSince(30_000)).toBe("0m");
    expect(formatSince(59 * 60_000 + 59_000)).toBe("59m");
    expect(formatSince(60 * 60_000)).toBe("1h 00m");
    expect(formatSince(60 * 60_000 + 5 * 60_000)).toBe("1h 05m");
    expect(formatSince(12 * 3_600_000 + 57 * 60_000)).toBe("12h 57m");
    expect(formatSince(47 * 3_600_000 + 59 * 60_000)).toBe("47h 59m");
    expect(formatSince(48 * 3_600_000)).toBe("2d 0h");
    expect(formatSince(2 * 24 * 3_600_000 + 13 * 3_600_000)).toBe("2d 13h");
  });

  it("returns 0m for negative and non-finite values", () => {
    expect(formatSince(0)).toBe("0m");
    expect(formatSince(-1)).toBe("0m");
    expect(formatSince(Number.NaN)).toBe("0m");
    expect(formatSince(Number.POSITIVE_INFINITY)).toBe("0m");
    expect(formatSince(Number.NEGATIVE_INFINITY)).toBe("0m");
  });
});

function headlineRow(symbol: string, riskState: string, premiumPct: number | null, signals: string[]) {
  return {
    listing: { tokenSymbol: symbol },
    report: {
      riskState,
      premiumPct,
      signals: signals.map((code) => ({ code })),
    },
  };
}

describe("headlineFor", () => {
  const close = "2026-12-03T21:00:00.000Z";
  const later = new Date("2026-12-04T09:57:00.000Z");
  const flagged = [
    headlineRow("AAPLx", "NORMAL", 0.1, []),
    headlineRow("NVDAx", "WATCH", 1.2, ["PREMIUM"]),
    headlineRow("NVDAon", "ALERT", -4.29, ["DISCOUNT"]),
  ];

  it("uses live prices while the regular session is open", () => {
    expect(headlineFor(flagged, { phase: "REGULAR", lastRegularClose: close }, later)).toBe(
      "NYSE open. 2 of 3 tokens trade beyond the premium threshold vs live prices; largest NVDAon -4.29%.",
    );
  });

  it("names the close weekday and the largest flagged token after hours", () => {
    expect(headlineFor(flagged, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. 2 of 3 tokens trade beyond the premium threshold vs the Thu close; largest NVDAon -4.29%.",
    );
  });

  it("says every token is within the threshold when none are flagged", () => {
    const calm = [
      headlineRow("AAPLx", "NORMAL", 0.1, []),
      headlineRow("NVDAx", "NORMAL", 0.2, ["THIN_LIQUIDITY"]),
      headlineRow("NVDAon", "WATCH", 0.3, []),
    ];
    expect(headlineFor(calm, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. All 3 tokens are within the premium threshold vs the Thu close.",
    );
  });

  it("appends the insufficient-data count when every row is comparable", () => {
    const mixed = [
      headlineRow("AAPLx", "INSUFFICIENT_DATA", 0.5, ["INSUFFICIENT_DATA"]),
      headlineRow("NVDAx", "WATCH", 1.2, ["PREMIUM"]),
      headlineRow("NVDAon", "ALERT", -4.29, ["DISCOUNT"]),
    ];
    expect(headlineFor(mixed, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. 2 of 3 tokens trade beyond the premium threshold vs the Thu close; largest NVDAon -4.29%. 1 with insufficient data.",
    );
  });

  it("counts a flagged row beside a row without a premium as without a valid comparison", () => {
    const mixed = [
      headlineRow("AAPLx", "INSUFFICIENT_DATA", null, ["INSUFFICIENT_DATA"]),
      headlineRow("NVDAx", "WATCH", 1.2, ["PREMIUM"]),
      headlineRow("NVDAon", "ALERT", -4.29, ["DISCOUNT"]),
    ];
    expect(headlineFor(mixed, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. 2 of 3 tokens trade beyond the premium threshold vs the Thu close; largest NVDAon -4.29%. 1 without a valid comparison.",
    );
  });

  it("does not claim all tokens are within the threshold when one premium is null", () => {
    const rows = [
      headlineRow("AAPLx", "INSUFFICIENT_DATA", null, ["NO_REFERENCE"]),
      headlineRow("NVDAx", "NORMAL", 0.2, []),
      headlineRow("NVDAon", "NORMAL", 0.3, []),
    ];
    expect(headlineFor(rows, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. 2 of 3 tokens are within the premium threshold vs the Thu close. 1 without a valid comparison.",
    );
  });

  it("says no comparison is available when every premium is null", () => {
    const rows = [
      headlineRow("AAPLx", "INSUFFICIENT_DATA", null, []),
      headlineRow("NVDAx", "INSUFFICIENT_DATA", Number.NaN, []),
      headlineRow("NVDAon", "INSUFFICIENT_DATA", Number.POSITIVE_INFINITY, []),
    ];
    expect(headlineFor(rows, { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. No premium comparison is available vs the Thu close. 3 without a valid comparison.",
    );
  });

  it("says no comparison is available for zero rows", () => {
    expect(headlineFor([], { phase: "AFTER_HOURS", lastRegularClose: close }, later)).toBe(
      "NYSE closed 12h 57m ago. No premium comparison is available vs the Thu close.",
    );
  });

  it("treats negative zero as comparable", () => {
    const rows = [headlineRow("AAPLx", "NORMAL", -0, [])];
    expect(headlineFor(rows, { phase: "REGULAR", lastRegularClose: close }, later)).toBe(
      "NYSE open. All 1 tokens are within the premium threshold vs live prices.",
    );
  });

  it("omits the age and the weekday when the last regular close is null", () => {
    const rows = [headlineRow("NVDAon", "ALERT", -4.29, ["DISCOUNT"])];
    expect(headlineFor(rows, { phase: "WEEKEND", lastRegularClose: null }, later)).toBe(
      "NYSE closed. 1 of 1 tokens trade beyond the premium threshold vs the close; largest NVDAon -4.29%.",
    );
  });
});

describe("displayHeadline", () => {
  const rows = [headlineRow("NVDAon", "ALERT", -4.29, ["DISCOUNT"])];

  it("prefixes replay and uses the evaluated session", () => {
    const evaluatedAt = "2026-12-09T22:30:00.000Z";
    const evaluated = { phase: "AFTER_HOURS", lastRegularClose: "2026-12-09T21:00:00.000Z" };
    const text = displayHeadline(
      rows,
      evaluated,
      new Date(evaluatedAt),
      { capturedAt: "2026-12-09T13:00:00.000Z" },
      evaluatedAt,
    );
    expect(text).toBe(
      "Replay as of 09 Dec 22:30 UTC: NYSE closed 1h 30m ago. 1 of 1 tokens trade beyond the premium threshold vs the Wed close; largest NVDAon -4.29%.",
    );
  });

  it("leaves a live headline unprefixed", () => {
    const session = { phase: "REGULAR", lastRegularClose: "2026-12-08T21:00:00.000Z" };
    expect(displayHeadline(rows, session, new Date("2026-12-09T15:00:00.000Z"), null, "2026-12-09T15:00:00.000Z")).toBe(
      "NYSE open. 1 of 1 tokens trade beyond the premium threshold vs live prices; largest NVDAon -4.29%.",
    );
  });
});

describe("telemetryStatusLabel", () => {
  it("shows OK when the call succeeded and httpStatus is null", () => {
    expect(telemetryStatusLabel({ ok: true, httpStatus: null, reason: null })).toBe("OK");
  });

  it("shows the reason when the call failed and httpStatus is null", () => {
    expect(telemetryStatusLabel({ ok: false, httpStatus: null, reason: "unavailable" })).toBe("unavailable");
  });

  it("shows the numeric status when it is present", () => {
    expect(telemetryStatusLabel({ ok: true, httpStatus: 200, reason: null })).toBe("200");
    expect(telemetryStatusLabel({ ok: false, httpStatus: 429, reason: "rate_limited" })).toBe("429");
  });
});

describe("transitionRefreshDelayMs", () => {
  const at = "2026-12-03T14:30:00.000Z";
  const atMs = Date.parse(at);

  it("returns null when there is no transition or the instant cannot be parsed", () => {
    expect(transitionRefreshDelayMs(null, atMs)).toBeNull();
    expect(transitionRefreshDelayMs("not-a-date", atMs)).toBeNull();
    expect(transitionRefreshDelayMs("", atMs)).toBeNull();
    expect(transitionRefreshDelayMs(at, Number.NaN)).toBeNull();
  });

  it("waits until 1500 ms after a future transition", () => {
    expect(transitionRefreshDelayMs(at, atMs - 60_000)).toBe(61_500);
    expect(transitionRefreshDelayMs(at, atMs - 1)).toBe(1_501);
    expect(transitionRefreshDelayMs(at, atMs)).toBe(1_500);
  });

  it("still fires shortly after a transition that passed within the grace", () => {
    expect(transitionRefreshDelayMs(at, atMs + 1_000)).toBe(500);
    expect(transitionRefreshDelayMs(at, atMs + 1_499)).toBe(1);
    expect(transitionRefreshDelayMs(at, atMs + 1_500)).toBe(0);
  });

  it("returns null once the transition is more than 1500 ms in the past", () => {
    expect(transitionRefreshDelayMs(at, atMs + 1_501)).toBeNull();
    expect(transitionRefreshDelayMs(at, atMs + 3_600_000)).toBeNull();
  });

  it("returns null when the transition is more than 24 hours ahead", () => {
    const day = 86_400_000;
    expect(transitionRefreshDelayMs(at, atMs - day)).toBe(day + 1_500);
    expect(transitionRefreshDelayMs(at, atMs - day - 1)).toBeNull();
    expect(transitionRefreshDelayMs(at, atMs - 3 * day)).toBeNull();
  });
});

describe("nextPhaseText", () => {
  const at = "2026-12-03T14:30:00.000Z";
  const atMs = Date.parse(at);

  it("reads n/a when there is no usable transition", () => {
    expect(nextPhaseText(null, null, atMs)).toBe("next: n/a");
    expect(nextPhaseText("REGULAR", null, atMs)).toBe("next: n/a");
    expect(nextPhaseText(null, at, atMs)).toBe("next: n/a");
    expect(nextPhaseText("REGULAR", "not-a-date", atMs)).toBe("next: n/a");
  });

  it("shows the label and a countdown before the transition", () => {
    expect(nextPhaseText("REGULAR", at, atMs - 249_000)).toBe("next: REGULAR in 4m 09s");
    expect(nextPhaseText("AFTER_HOURS", at, atMs - 3_725_000)).toBe("next: AFTER-HOURS in 1h 02m 05s");
    expect(nextPhaseText("REGULAR", at, atMs - 500)).toBe("next: REGULAR in 0s");
  });

  it("shows the new phase as updating once the instant has passed", () => {
    expect(nextPhaseText("REGULAR", at, atMs)).toBe(`REGULAR now ${DOT} updating`);
    expect(nextPhaseText("REGULAR", at, atMs + 20_000)).toBe(`REGULAR now ${DOT} updating`);
    expect(nextPhaseText("OVERNIGHT_CLOSED", at, atMs + 1)).toBe(`OVERNIGHT now ${DOT} updating`);
  });
});
