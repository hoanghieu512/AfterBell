import { describe, expect, it } from "vitest";
import type { ExecutionQuote, PoolSnapshot, PriceSnapshot, RiskSignalCode } from "../../models";
import { evaluateRisk, type RiskInput } from "../riskEngine";
import { DEFAULT_THRESHOLDS } from "../thresholds";

// Assembled at runtime so the literal words never appear in source.
const FORBIDDEN_WORDS = [["SA", "FE"].join(""), ["EXECUTE", "NOW"].join(" "), ["WAIT FOR", "NYSE"].join(" ")];

const NOW = new Date("2026-06-10T15:00:00Z");
const LAST_CLOSE = new Date("2026-06-09T20:00:00Z");

function isoAgo(seconds: number, from: Date = NOW): string {
  return new Date(from.getTime() - seconds * 1000).toISOString();
}

function price(overrides: Partial<PriceSnapshot> = {}): PriceSnapshot {
  return {
    priceUsd: 100,
    priceType: "LIVE_TRADFI",
    source: "test-ref",
    sourceTimestamp: isoAgo(10),
    fetchedAt: NOW.toISOString(),
    dataMode: "LIVE",
    ...overrides,
  };
}

function pool(overrides: Partial<PoolSnapshot> = {}): PoolSnapshot {
  return {
    poolAddress: "pool-1",
    dexName: "dex",
    chain: "solana",
    liquidityUsd: 1_000_000,
    volume24hUsd: 500_000,
    priceUsd: 100,
    source: "test-pool",
    sourceTimestamp: isoAgo(10),
    fetchedAt: NOW.toISOString(),
    dataMode: "LIVE",
    ...overrides,
  };
}

function quote(overrides: Partial<ExecutionQuote> = {}): ExecutionQuote {
  return {
    inputMint: "in",
    outputMint: "out",
    inputAmount: "1000",
    outputAmount: "10",
    priceImpactPct: 0.1,
    slippageBps: 50,
    routeSummary: null,
    source: "jupiter",
    quotedAt: NOW.toISOString(),
    expiresAt: null,
    dataMode: "LIVE",
    ...overrides,
  };
}

/** A clean regular-session input: fresh live reference, fresh on-chain price at +0.2%, deep pool. */
function base(overrides: Partial<RiskInput> = {}): RiskInput {
  return {
    underlyingAssetId: "nvda",
    tokenizedListingId: "nvda-listing",
    referencePrice: price(),
    onchainPrice: price({ priceUsd: 100.2, priceType: "ONCHAIN_TOKEN_PRICE", source: "test-chain" }),
    pools: [pool()],
    session: { phase: "REGULAR", referencePolicy: "LIVE_TRADFI", lastRegularClose: LAST_CLOSE },
    now: NOW,
    ...overrides,
  };
}

/** A clean after-hours input using the last official close as reference. */
function afterHours(overrides: Partial<RiskInput> = {}): RiskInput {
  return base({
    referencePrice: price({ priceType: "LAST_OFFICIAL_CLOSE", sourceTimestamp: LAST_CLOSE.toISOString() }),
    session: { phase: "AFTER_HOURS", referencePolicy: "LAST_OFFICIAL_CLOSE", lastRegularClose: LAST_CLOSE },
    ...overrides,
  });
}

function codes(input: RiskInput, t = DEFAULT_THRESHOLDS): RiskSignalCode[] {
  return evaluateRisk(input, t).signals.map((s) => s.code);
}

function onchain(priceUsd: number | null, sourceTimestamp: string | null = isoAgo(10)): PriceSnapshot {
  return price({ priceUsd, priceType: "ONCHAIN_TOKEN_PRICE", sourceTimestamp });
}

describe("clean baseline", () => {
  it("has no signals and a small positive premium", () => {
    const report = evaluateRisk(base());
    expect(report.signals).toEqual([]);
    expect(report.riskState).toBe("NORMAL");
    expect(report.premiumPct).toBeCloseTo(0.2, 6);
    expect(report.premiumBasis).toBe("LIVE_TRADFI");
    expect(report.volumeLiquidityRatio).toBe(0.5);
  });
});

describe("premium and discount thresholds", () => {
  const premiumOf = (p: number) => evaluateRisk(base({ onchainPrice: onchain(p) }));

  it("does not signal just below the premium warning", () => {
    expect(premiumOf(100.99).signals).toEqual([]);
  });
  it("warns exactly at the premium warning threshold", () => {
    const s = premiumOf(101).signals[0];
    expect(s?.code).toBe("PREMIUM");
    expect(s?.severity).toBe("warning");
    expect(s?.threshold).toBe(1.0);
    expect(s?.message).toBe("+1.00% vs Live TradFi, beyond the ±1% warning threshold");
  });
  it("stays at warning just below the premium critical threshold", () => {
    expect(premiumOf(102.99).signals[0]?.severity).toBe("warning");
  });
  it("is critical exactly at the premium critical threshold", () => {
    const s = premiumOf(103).signals[0];
    expect(s?.code).toBe("PREMIUM");
    expect(s?.severity).toBe("critical");
    expect(s?.threshold).toBe(3.0);
  });
  it("does not signal just above the discount warning", () => {
    expect(premiumOf(99.01).signals).toEqual([]);
  });
  it("warns exactly at the discount warning threshold", () => {
    const s = premiumOf(99).signals[0];
    expect(s?.code).toBe("DISCOUNT");
    expect(s?.severity).toBe("warning");
  });
  it("stays at warning just above the discount critical threshold", () => {
    expect(premiumOf(97.01).signals[0]?.severity).toBe("warning");
  });
  it("is critical exactly at the discount critical threshold", () => {
    expect(premiumOf(97).signals[0]?.severity).toBe("critical");
  });
  it("honors custom thresholds with exact float values", () => {
    const t = { ...DEFAULT_THRESHOLDS, premiumPct: { warning: 50, critical: 100 } };
    const report = evaluateRisk(
      base({ referencePrice: price({ priceUsd: 1 }), onchainPrice: onchain(1.5) }),
      t,
    );
    expect(report.premiumPct).toBe(50);
    expect(report.signals[0]?.code).toBe("PREMIUM");
  });
  it("names the last close basis in the message", () => {
    const report = evaluateRisk(afterHours({ onchainPrice: onchain(101.2) }));
    expect(report.premiumBasis).toBe("LAST_OFFICIAL_CLOSE");
    expect(report.signals[0]?.message).toBe("+1.20% vs Last Close, beyond the ±1% warning threshold");
  });
});

describe("liquidity thresholds", () => {
  const withLiquidity = (liquidityUsd: number) =>
    evaluateRisk(base({ pools: [pool({ liquidityUsd })] }));

  it("does not signal exactly at the warning threshold", () => {
    expect(withLiquidity(250_000).signals).toEqual([]);
  });
  it("warns just below the warning threshold", () => {
    const s = withLiquidity(249_999.99).signals[0];
    expect(s?.code).toBe("THIN_LIQUIDITY");
    expect(s?.severity).toBe("warning");
    expect(s?.threshold).toBe(250_000);
  });
  it("stays at warning exactly at the critical threshold", () => {
    expect(withLiquidity(50_000).signals[0]?.severity).toBe("warning");
  });
  it("is critical just below the critical threshold", () => {
    const s = withLiquidity(49_999.99).signals[0];
    expect(s?.severity).toBe("critical");
    expect(s?.threshold).toBe(50_000);
  });
});

describe("price impact thresholds", () => {
  const withImpact = (priceImpactPct: number, source: "jupiter" | "indicative" = "jupiter") =>
    evaluateRisk(base({ quote: quote({ priceImpactPct, source }), quoteStatus: "OK" }));

  it("does not signal just below the warning threshold", () => {
    expect(withImpact(0.99).signals).toEqual([]);
  });
  it("warns exactly at the warning threshold", () => {
    const s = withImpact(1.0).signals[0];
    expect(s?.code).toBe("HIGH_PRICE_IMPACT");
    expect(s?.severity).toBe("warning");
  });
  it("stays at warning just below the critical threshold", () => {
    expect(withImpact(2.99).signals[0]?.severity).toBe("warning");
  });
  it("is critical exactly at the critical threshold", () => {
    expect(withImpact(3.0).signals[0]?.severity).toBe("critical");
  });
  it("caps an indicative quote at warning even far above the critical threshold", () => {
    const report = withImpact(10, "indicative");
    expect(report.signals[0]?.code).toBe("HIGH_PRICE_IMPACT");
    expect(report.signals[0]?.severity).toBe("warning");
    expect(report.riskState).toBe("WATCH");
  });
  it("ignores a quote with null price impact", () => {
    expect(codes(base({ quote: quote({ priceImpactPct: null }) }))).toEqual([]);
  });
});

describe("low activity threshold", () => {
  const withVolume = (volume24hUsd: number | null) =>
    evaluateRisk(base({ pools: [pool({ volume24hUsd })] }));

  it("does not signal exactly at the threshold", () => {
    expect(withVolume(10_000).signals).toEqual([]);
  });
  it("warns just below the threshold", () => {
    const s = withVolume(9_999.99).signals[0];
    expect(s?.code).toBe("LOW_ACTIVITY");
    expect(s?.severity).toBe("warning");
    expect(s?.threshold).toBe(10_000);
  });
  it("does not signal when volume is null", () => {
    expect(withVolume(null).signals).toEqual([]);
  });
});

describe("on-chain freshness threshold", () => {
  it("is fresh exactly at the stale threshold", () => {
    expect(codes(base({ onchainPrice: onchain(100.2, isoAgo(300)) }))).toEqual([]);
  });
  it("is stale just above the threshold", () => {
    const report = evaluateRisk(base({ onchainPrice: onchain(100.2, isoAgo(301)) }));
    expect(report.signals[0]?.code).toBe("STALE_ONCHAIN_DATA");
    expect(report.signals[0]?.severity).toBe("warning");
    expect(report.signals[0]?.threshold).toBe(300);
  });
  it("is stale with a null timestamp", () => {
    expect(codes(base({ onchainPrice: onchain(100.2, null) }))).toContain("STALE_ONCHAIN_DATA");
  });
  it("blocks the premium when stale", () => {
    const report = evaluateRisk(base({ onchainPrice: onchain(110, isoAgo(301)) }));
    expect(report.premiumPct).toBeNull();
    expect(report.premiumBasis).toBeNull();
    expect(codes(base({ onchainPrice: onchain(110, isoAgo(301)) }))).not.toContain("PREMIUM");
  });
});

describe("reference validity", () => {
  it("LIVE_TRADFI policy accepts a live reference exactly at the live threshold", () => {
    const report = evaluateRisk(base({ referencePrice: price({ sourceTimestamp: isoAgo(120) }) }));
    expect(report.premiumPct).not.toBeNull();
    expect(report.signals).toEqual([]);
  });
  it("LIVE_TRADFI policy rejects a live reference just above the live threshold", () => {
    const report = evaluateRisk(base({ referencePrice: price({ sourceTimestamp: isoAgo(121) }) }));
    expect(report.premiumPct).toBeNull();
    expect(report.premiumBasis).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
    expect(report.signals[0]?.severity).toBe("warning");
  });
  it("LIVE_TRADFI policy rejects a live reference with a null timestamp", () => {
    const report = evaluateRisk(base({ referencePrice: price({ sourceTimestamp: null }) }));
    expect(report.premiumPct).toBeNull();
    expect(codes(base({ referencePrice: price({ sourceTimestamp: null }) }))).toContain("STALE_REFERENCE");
  });
  it("rejects a LAST_OFFICIAL_CLOSE reference during REGULAR", () => {
    const input = base({
      referencePrice: price({ priceType: "LAST_OFFICIAL_CLOSE", sourceTimestamp: LAST_CLOSE.toISOString() }),
    });
    const report = evaluateRisk(input);
    expect(report.premiumPct).toBeNull();
    expect(report.premiumBasis).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
    expect(report.signals[0]?.severity).toBe("warning");
  });
  it("LAST_OFFICIAL_CLOSE policy accepts the latest close", () => {
    const report = evaluateRisk(afterHours());
    expect(report.premiumPct).not.toBeNull();
    expect(report.premiumBasis).toBe("LAST_OFFICIAL_CLOSE");
    expect(report.signals).toEqual([]);
  });
  it("LAST_OFFICIAL_CLOSE policy accepts a close stamped exactly 5 minutes before lastRegularClose", () => {
    const report = evaluateRisk(
      afterHours({
        referencePrice: price({
          priceType: "LAST_OFFICIAL_CLOSE",
          sourceTimestamp: isoAgo(300, LAST_CLOSE),
        }),
      }),
    );
    expect(report.premiumPct).not.toBeNull();
  });
  it("LAST_OFFICIAL_CLOSE policy rejects a close stamped just over 5 minutes before lastRegularClose", () => {
    const report = evaluateRisk(
      afterHours({
        referencePrice: price({
          priceType: "LAST_OFFICIAL_CLOSE",
          sourceTimestamp: isoAgo(301, LAST_CLOSE),
        }),
      }),
    );
    expect(report.premiumPct).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
  });
  it("LAST_OFFICIAL_CLOSE policy rejects a close from the previous day", () => {
    const report = evaluateRisk(
      afterHours({
        referencePrice: price({
          priceType: "LAST_OFFICIAL_CLOSE",
          sourceTimestamp: "2026-06-08T20:00:00Z",
        }),
      }),
    );
    expect(report.premiumPct).toBeNull();
    expect(report.premiumBasis).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
    expect(report.signals[0]?.severity).toBe("warning");
  });
  it("LAST_OFFICIAL_CLOSE policy rejects a LIVE_TRADFI reference", () => {
    const report = evaluateRisk(afterHours({ referencePrice: price() }));
    expect(report.premiumPct).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
  });
  it("LAST_OFFICIAL_CLOSE policy rejects a close when lastRegularClose is unknown", () => {
    const report = evaluateRisk(
      afterHours({
        session: { phase: "AFTER_HOURS", referencePolicy: "LAST_OFFICIAL_CLOSE", lastRegularClose: null },
      }),
    );
    expect(report.premiumPct).toBeNull();
    expect(report.signals[0]?.code).toBe("STALE_REFERENCE");
  });
  it("UNKNOWN policy gives no premium and a warning INSUFFICIENT_DATA", () => {
    const report = evaluateRisk(
      base({ session: { phase: "UNKNOWN", referencePolicy: "UNKNOWN", lastRegularClose: null } }),
    );
    expect(report.premiumPct).toBeNull();
    expect(report.premiumBasis).toBeNull();
    const s = report.signals.find((x) => x.code === "INSUFFICIENT_DATA");
    expect(s?.severity).toBe("warning");
    expect(report.riskState).toBe("WATCH");
  });
  it("TOKENIZED_AGGREGATE reference never yields a premium", () => {
    for (const input of [
      base({ referencePrice: price({ priceType: "TOKENIZED_AGGREGATE" }) }),
      afterHours({ referencePrice: price({ priceType: "TOKENIZED_AGGREGATE" }) }),
    ]) {
      const report = evaluateRisk(input);
      expect(report.premiumPct).toBeNull();
      expect(report.premiumBasis).toBeNull();
      expect(report.signals.find((x) => x.code === "NO_REFERENCE")?.severity).toBe("info");
    }
  });
  it("UNAVAILABLE or null-price reference gives NO_REFERENCE and no premium", () => {
    const unavailable = evaluateRisk(base({ referencePrice: price({ priceType: "UNAVAILABLE", priceUsd: null }) }));
    expect(unavailable.premiumPct).toBeNull();
    expect(unavailable.signals[0]?.code).toBe("NO_REFERENCE");
    const nullPrice = evaluateRisk(base({ referencePrice: price({ priceUsd: null }) }));
    expect(nullPrice.premiumPct).toBeNull();
    expect(nullPrice.signals[0]?.code).toBe("NO_REFERENCE");
  });
});

describe("pool selection", () => {
  it("picks the pool with the largest liquidity", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "small", liquidityUsd: 20_000, volume24hUsd: 100 }),
          pool({ poolAddress: "big", liquidityUsd: 2_000_000, volume24hUsd: 1_000_000 }),
          pool({ poolAddress: "mid", liquidityUsd: 400_000, volume24hUsd: 100 }),
        ],
      }),
    );
    expect(report.volumeLiquidityRatio).toBe(0.5);
    expect(report.signals).toEqual([]);
  });
  it("ignores pools with null liquidity", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "nolq", liquidityUsd: null, volume24hUsd: 5 }),
          pool({ poolAddress: "ok", liquidityUsd: 1_000_000, volume24hUsd: 250_000 }),
        ],
      }),
    );
    expect(report.volumeLiquidityRatio).toBe(0.25);
    expect(report.signals).toEqual([]);
  });
  it("gives INSUFFICIENT_DATA warning with 'no pool liquidity' when no pool has liquidity", () => {
    const report = evaluateRisk(base({ pools: [pool({ liquidityUsd: null })] }));
    const s = report.signals.find((x) => x.code === "INSUFFICIENT_DATA");
    expect(s?.severity).toBe("warning");
    expect(s?.message).toBe("no pool liquidity");
    expect(report.signals.some((x) => x.code === "THIN_LIQUIDITY")).toBe(false);
    expect(report.volumeLiquidityRatio).toBeNull();
  });
  it("evaluates low activity on total volume, not on the chosen pool only", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "quiet-small", liquidityUsd: 300_000, volume24hUsd: 1 }),
          pool({ poolAddress: "busy-big", liquidityUsd: 900_000, volume24hUsd: 400_000 }),
        ],
      }),
    );
    expect(codes(base({ pools: [pool({ liquidityUsd: 300_000, volume24hUsd: 1 })] }))).toContain("LOW_ACTIVITY");
    expect(report.signals).toEqual([]);
  });
});

describe("signal messages", () => {
  it("formats a critical discount message", () => {
    const report = evaluateRisk(
      afterHours({ referencePrice: price({ priceUsd: 100, priceType: "LAST_OFFICIAL_CLOSE", sourceTimestamp: LAST_CLOSE.toISOString() }), onchainPrice: onchain(95.71) }),
    );
    const s = report.signals.find((x) => x.code === "DISCOUNT");
    expect(s?.severity).toBe("critical");
    expect(s?.message).toBe("-4.29% vs Last Close, beyond the ±3% critical threshold");
  });
  it("formats a critical premium and a fractional threshold", () => {
    const t = { ...DEFAULT_THRESHOLDS, premiumPct: { warning: 0.25, critical: 1.5 } };
    const warn = evaluateRisk(base({ onchainPrice: onchain(100.3) }), t).signals[0];
    expect(warn?.message).toBe("+0.30% vs Live TradFi, beyond the ±0.25% warning threshold");
    const crit = evaluateRisk(base({ onchainPrice: onchain(102) }), t).signals[0];
    expect(crit?.message).toBe("+2.00% vs Live TradFi, beyond the ±1.5% critical threshold");
  });
  it("formats a critical thin liquidity message", () => {
    const s = evaluateRisk(base({ pools: [pool({ liquidityUsd: 21_105 })] })).signals.find(
      (x) => x.code === "THIN_LIQUIDITY",
    );
    expect(s?.message).toBe("Top pool liquidity $21.1K is below the $50K critical threshold");
  });
  it("formats a warning thin liquidity message", () => {
    const s = evaluateRisk(base({ pools: [pool({ liquidityUsd: 100_000 })] })).signals.find(
      (x) => x.code === "THIN_LIQUIDITY",
    );
    expect(s?.message).toBe("Top pool liquidity $100K is below the $250K warning threshold");
  });
  it("formats a low activity message", () => {
    const s = evaluateRisk(base({ pools: [pool({ volume24hUsd: 2 })] })).signals.find(
      (x) => x.code === "LOW_ACTIVITY",
    );
    expect(s?.message).toBe("24h volume across all pools $2 is below the $10K warning threshold");
  });
});

describe("low activity across pools", () => {
  const lowActivity = (r: ReturnType<typeof evaluateRisk>) => r.signals.find((x) => x.code === "LOW_ACTIVITY");

  it("sums volume over pools including null liquidity and ignores null volume", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "a", liquidityUsd: 21_105, volume24hUsd: 0 }),
          pool({ poolAddress: "b", liquidityUsd: null, volume24hUsd: 24_800 }),
          pool({ poolAddress: "c", liquidityUsd: 1_000, volume24hUsd: null }),
        ],
      }),
    );
    expect(lowActivity(report)).toBeUndefined();
  });
  it("fires when the sum is below the threshold", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "a", liquidityUsd: 1_000_000, volume24hUsd: 4_000 }),
          pool({ poolAddress: "b", liquidityUsd: null, volume24hUsd: 5_000 }),
        ],
      }),
    );
    const s = lowActivity(report);
    expect(s?.severity).toBe("warning");
    expect(s?.metricValue).toBe(9_000);
    expect(s?.threshold).toBe(10_000);
    expect(s?.message).toBe("24h volume across all pools $9K is below the $10K warning threshold");
  });
  it("does not fire when no pool has a numeric volume", () => {
    const report = evaluateRisk(
      base({ pools: [pool({ volume24hUsd: null }), pool({ poolAddress: "b", volume24hUsd: Number.NaN })] }),
    );
    expect(lowActivity(report)).toBeUndefined();
  });
  it("ignores negative volumes", () => {
    const report = evaluateRisk(base({ pools: [pool({ volume24hUsd: -5 })] }));
    expect(lowActivity(report)).toBeUndefined();
  });
  it("is evaluated when no pool has liquidity", () => {
    const report = evaluateRisk(
      base({
        pools: [
          pool({ poolAddress: "a", liquidityUsd: null, volume24hUsd: 100 }),
          pool({ poolAddress: "b", liquidityUsd: null, volume24hUsd: 200 }),
        ],
      }),
    );
    const sigCodes = report.signals.map((s) => s.code);
    expect(sigCodes).toContain("INSUFFICIENT_DATA");
    expect(sigCodes).toContain("LOW_ACTIVITY");
    expect(lowActivity(report)?.metricValue).toBe(300);
  });
});

describe("quote status", () => {
  it("NO_ROUTE gives a NO_ROUTE warning", () => {
    const report = evaluateRisk(base({ quote: null, quoteStatus: "NO_ROUTE" }));
    expect(report.signals[0]?.code).toBe("NO_ROUTE");
    expect(report.signals[0]?.severity).toBe("warning");
    expect(report.riskState).toBe("WATCH");
  });
  it("ERROR status adds no signal by itself", () => {
    expect(codes(base({ quote: null, quoteStatus: "ERROR" }))).toEqual([]);
  });
});

describe("aggregate risk state", () => {
  it("is NORMAL when everything is clean", () => {
    expect(evaluateRisk(base()).riskState).toBe("NORMAL");
  });
  it("is WATCH with one warning", () => {
    const report = evaluateRisk(base({ pools: [pool({ liquidityUsd: 100_000 })] }));
    expect(report.signals.map((s) => s.severity)).toEqual(["warning"]);
    expect(report.riskState).toBe("WATCH");
  });
  it("is ALERT with one critical", () => {
    const report = evaluateRisk(base({ onchainPrice: onchain(104) }));
    expect(report.signals.map((s) => s.severity)).toEqual(["critical"]);
    expect(report.riskState).toBe("ALERT");
  });
  it("is INSUFFICIENT_DATA when the on-chain price is missing", () => {
    const report = evaluateRisk(base({ onchainPrice: onchain(null) }));
    const s = report.signals.find((x) => x.code === "INSUFFICIENT_DATA");
    expect(s?.severity).toBe("critical");
    expect(report.riskState).toBe("INSUFFICIENT_DATA");
  });
  it("is INSUFFICIENT_DATA with no reference and no pools", () => {
    const report = evaluateRisk(
      base({ referencePrice: price({ priceType: "UNAVAILABLE", priceUsd: null }), pools: [] }),
    );
    expect(report.premiumPct).toBeNull();
    expect(report.riskState).toBe("INSUFFICIENT_DATA");
  });
  it("is NORMAL with only info signals", () => {
    const report = evaluateRisk(base({ referencePrice: price({ priceType: "TOKENIZED_AGGREGATE" }) }));
    expect(report.signals.map((s) => s.severity)).toEqual(["info"]);
    expect(report.riskState).toBe("NORMAL");
  });
});

describe("recorded snapshots", () => {
  it("a snapshot-mode on-chain price from 3 days ago is STALE_ONCHAIN_DATA", () => {
    const threeDays = 3 * 24 * 3600;
    const report = evaluateRisk(
      base({
        onchainPrice: price({
          priceUsd: 100.2,
          priceType: "ONCHAIN_TOKEN_PRICE",
          dataMode: "RECORDED_SNAPSHOT",
          sourceTimestamp: isoAgo(threeDays),
          fetchedAt: NOW.toISOString(),
        }),
      }),
    );
    expect(report.signals.some((s) => s.code === "STALE_ONCHAIN_DATA")).toBe(true);
    expect(report.premiumPct).toBeNull();
  });
  it("a fresh snapshot-mode input gets no special signal", () => {
    const report = evaluateRisk(
      base({ onchainPrice: price({ priceUsd: 100.2, dataMode: "RECORDED_SNAPSHOT" }) }),
    );
    expect(report.signals).toEqual([]);
  });
});

describe("signal ordering and content", () => {
  it("sorts critical, then warning, then info", () => {
    const report = evaluateRisk(
      base({
        referencePrice: price({ priceType: "TOKENIZED_AGGREGATE" }),
        pools: [pool({ liquidityUsd: 40_000, volume24hUsd: 100 })],
        quote: null,
        quoteStatus: "NO_ROUTE",
      }),
    );
    expect(report.signals.map((s) => s.severity)).toEqual(["critical", "warning", "warning", "info"]);
    expect(report.signals[0]?.code).toBe("THIN_LIQUIDITY");
    expect(report.signals[3]?.code).toBe("NO_REFERENCE");
  });
  it("carries metricValue and threshold on threshold signals", () => {
    const report = evaluateRisk(base({ onchainPrice: onchain(103.5) }));
    const s = report.signals[0];
    expect(s?.metricValue).toBeCloseTo(3.5, 6);
    expect(s?.threshold).toBe(3.0);
  });
  it("never uses forbidden verdict words in messages", () => {
    const report = evaluateRisk(
      base({
        onchainPrice: onchain(110),
        pools: [pool({ liquidityUsd: 1_000, volume24hUsd: 1 })],
        quote: quote({ priceImpactPct: 9 }),
        quoteStatus: "NO_ROUTE",
      }),
    );
    for (const s of report.signals) {
      const upper = s.message.toUpperCase();
      for (const word of FORBIDDEN_WORDS) expect(upper).not.toContain(word);
    }
  });
  it("computes calculatedAt from now and ignores fetchedAt for ages", () => {
    const report = evaluateRisk(
      base({ onchainPrice: price({ priceUsd: 100.2, sourceTimestamp: isoAgo(1000), fetchedAt: NOW.toISOString() }) }),
    );
    expect(report.calculatedAt).toBe(NOW.toISOString());
    expect(report.signals[0]?.code).toBe("STALE_ONCHAIN_DATA");
  });
});

describe("invalid on-chain price", () => {
  for (const [label, value] of [
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["0", 0],
    ["-1", -1],
  ] as const) {
    it(`treats ${label} as missing`, () => {
      const report = evaluateRisk(base({ onchainPrice: onchain(value) }));
      const sig = report.signals.find((s) => s.code === "INSUFFICIENT_DATA");
      expect(sig?.severity).toBe("critical");
      expect(sig?.message).toBe("on-chain price is missing or invalid");
      expect(report.signals.some((s) => s.code === "STALE_ONCHAIN_DATA")).toBe(false);
      expect(report.premiumPct).toBeNull();
      expect(report.riskState).toBe("INSUFFICIENT_DATA");
    });
  }
});

describe("invalid reference price", () => {
  for (const [label, value] of [
    ["NaN", Number.NaN],
    ["0", 0],
  ] as const) {
    it(`treats ${label} as no reference`, () => {
      const report = evaluateRisk(base({ referencePrice: price({ priceUsd: value }) }));
      const sig = report.signals.find((s) => s.code === "NO_REFERENCE");
      expect(sig?.severity).toBe("info");
      expect(report.premiumPct).toBeNull();
    });
  }
});

describe("last close reference checks", () => {
  const closeRef = (sourceTimestamp: string, now: Date = NOW) =>
    afterHours({
      referencePrice: price({ priceType: "LAST_OFFICIAL_CLOSE", sourceTimestamp }),
      now,
    });

  it("flags a reference timestamp 1 minute after now", () => {
    const report = evaluateRisk(closeRef(new Date(NOW.getTime() + 60_000).toISOString()));
    const sig = report.signals.find((s) => s.code === "STALE_REFERENCE");
    expect(sig?.severity).toBe("warning");
    expect(sig?.message).toBe("last close reference timestamp is in the future");
    expect(report.premiumPct).toBeNull();
  });

  it("accepts a reference exactly 300 s before the close", () => {
    const report = evaluateRisk(closeRef(isoAgo(300, LAST_CLOSE)));
    expect(report.signals.some((s) => s.code === "STALE_REFERENCE")).toBe(false);
    expect(report.premiumPct).not.toBeNull();
    expect(report.premiumBasis).toBe("LAST_OFFICIAL_CLOSE");
  });

  it("flags a reference 301 s before the close with metric and threshold", () => {
    const report = evaluateRisk(closeRef(isoAgo(301, LAST_CLOSE)));
    const sig = report.signals.find((s) => s.code === "STALE_REFERENCE");
    expect(sig?.metricValue).toBe(301);
    expect(sig?.threshold).toBe(300);
    expect(report.premiumPct).toBeNull();
  });
});
