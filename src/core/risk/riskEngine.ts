import type {
  AssetRiskReport,
  ExecutionQuote,
  PoolSnapshot,
  PremiumBasis,
  PriceSnapshot,
  RiskSeverity,
  RiskSignal,
  RiskState,
} from "../models";
import type { ReferencePolicy, SessionPhase } from "../session/marketSession";
import {
  ageSeconds,
  formatThresholdPct,
  formatUsdCompact,
  premiumPct as calcPremiumPct,
  volumeLiquidityRatio as calcRatio,
} from "./calculations";
import { DEFAULT_THRESHOLDS, type RiskThresholds } from "./thresholds";

/** A last close counts as the latest one if it is stamped no earlier than this long before the close. */
const CLOSE_TOLERANCE_SECONDS = 5 * 60;

export type RiskInput = {
  underlyingAssetId: string;
  tokenizedListingId: string;
  referencePrice: PriceSnapshot;
  onchainPrice: PriceSnapshot;
  pools: PoolSnapshot[];
  quote?: ExecutionQuote | null;
  quoteStatus?: "OK" | "NO_ROUTE" | "ERROR";
  session: {
    phase: SessionPhase;
    referencePolicy: ReferencePolicy;
    lastRegularClose: Date | null;
  };
  now: Date;
};

const SEVERITY_RANK: Record<RiskSeverity, number> = { critical: 0, warning: 1, info: 2 };

function isNum(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function isPositivePrice(n: number | null | undefined): n is number {
  return isNum(n) && n > 0;
}

function basisLabel(basis: Exclude<PremiumBasis, null>): string {
  return basis === "LIVE_TRADFI" ? "Live TradFi" : "Last Close";
}

type ReferenceCheck = { valid: boolean; signal: RiskSignal | null };

/** Decides whether the reference may be used for a premium, per the session reference policy. */
function checkReference(input: RiskInput, t: RiskThresholds): ReferenceCheck {
  const ref = input.referencePrice;
  const { referencePolicy, lastRegularClose } = input.session;

  if (ref.priceType === "TOKENIZED_AGGREGATE" || ref.priceType === "UNAVAILABLE" || !isPositivePrice(ref.priceUsd)) {
    return {
      valid: false,
      signal: {
        code: "NO_REFERENCE",
        severity: "info",
        message: "no independent TradFi reference price available",
      },
    };
  }

  if (referencePolicy === "LIVE_TRADFI") {
    if (ref.priceType !== "LIVE_TRADFI") {
      return {
        valid: false,
        signal: {
          code: "STALE_REFERENCE",
          severity: "warning",
          message: `reference type ${ref.priceType} is not valid for premium during the regular session`,
        },
      };
    }
    const age = ageSeconds(ref.sourceTimestamp, input.now);
    if (age === null || age > t.liveTradfiStaleAfterSeconds) {
      return {
        valid: false,
        signal: {
          code: "STALE_REFERENCE",
          severity: "warning",
          message:
            age === null
              ? "live reference has no usable timestamp"
              : `live reference is ${Math.round(age)}s old, limit ${t.liveTradfiStaleAfterSeconds}s`,
          metricValue: age,
          threshold: t.liveTradfiStaleAfterSeconds,
        },
      };
    }
    return { valid: true, signal: null };
  }

  if (referencePolicy === "LAST_OFFICIAL_CLOSE") {
    const stale = (message: string): ReferenceCheck => ({
      valid: false,
      signal: { code: "STALE_REFERENCE", severity: "warning", message },
    });
    if (ref.priceType !== "LAST_OFFICIAL_CLOSE") {
      return stale(`reference type ${ref.priceType} is not the last official close`);
    }
    if (lastRegularClose === null) return stale("last regular close time is unknown");
    const refTime = ref.sourceTimestamp === null ? Number.NaN : Date.parse(ref.sourceTimestamp);
    if (Number.isNaN(refTime)) return stale("last close reference has no usable timestamp");
    if (refTime > input.now.getTime()) {
      return stale("last close reference timestamp is in the future");
    }
    if (refTime < lastRegularClose.getTime() - CLOSE_TOLERANCE_SECONDS * 1000) {
      return {
        valid: false,
        signal: {
          code: "STALE_REFERENCE",
          severity: "warning",
          message: "last close reference is older than the latest regular close",
          metricValue: (lastRegularClose.getTime() - refTime) / 1000,
          threshold: CLOSE_TOLERANCE_SECONDS,
        },
      };
    }
    return { valid: true, signal: null };
  }

  return {
    valid: false,
    signal: {
      code: "INSUFFICIENT_DATA",
      severity: "warning",
      message: "market session is unknown, reference policy cannot be applied",
    },
  };
}

/** Returns the pool with the largest non-null liquidity, or null when none has liquidity. */
function pickPool(pools: PoolSnapshot[]): PoolSnapshot | null {
  let best: PoolSnapshot | null = null;
  for (const pool of pools) {
    if (!isNum(pool.liquidityUsd)) continue;
    if (best === null || pool.liquidityUsd > (best.liquidityUsd as number)) best = pool;
  }
  return best;
}

/** Sums volume24hUsd over all pools with a finite value >= 0. Null when no pool has one. */
function sumVolume24hUsd(pools: PoolSnapshot[]): number | null {
  let total: number | null = null;
  for (const pool of pools) {
    const v = pool.volume24hUsd;
    if (isNum(v) && v >= 0) total = (total ?? 0) + v;
  }
  return total;
}

/** Evaluates premium, freshness, liquidity, activity and quote impact into an explainable report. */
export function evaluateRisk(
  input: RiskInput,
  thresholds: RiskThresholds = DEFAULT_THRESHOLDS,
): AssetRiskReport {
  const t = thresholds;
  const signals: RiskSignal[] = [];

  // Reference validity.
  const refCheck = checkReference(input, t);
  if (refCheck.signal) signals.push(refCheck.signal);

  // On-chain price.
  let onchainUsable = false;
  if (!isPositivePrice(input.onchainPrice.priceUsd)) {
    signals.push({
      code: "INSUFFICIENT_DATA",
      severity: "critical",
      message: "on-chain price is missing or invalid",
    });
  } else {
    const age = ageSeconds(input.onchainPrice.sourceTimestamp, input.now);
    if (age === null || age > t.onchainStaleAfterSeconds) {
      signals.push({
        code: "STALE_ONCHAIN_DATA",
        severity: "warning",
        message:
          age === null
            ? "on-chain price has no usable timestamp"
            : `on-chain price is ${Math.round(age)}s old, limit ${t.onchainStaleAfterSeconds}s`,
        metricValue: age,
        threshold: t.onchainStaleAfterSeconds,
      });
    } else {
      onchainUsable = true;
    }
  }

  // Premium.
  let premium: number | null = null;
  let basis: PremiumBasis = null;
  if (refCheck.valid && onchainUsable) {
    premium = calcPremiumPct(input.onchainPrice.priceUsd, input.referencePrice.priceUsd);
    if (premium !== null) {
      basis = input.referencePrice.priceType === "LIVE_TRADFI" ? "LIVE_TRADFI" : "LAST_OFFICIAL_CLOSE";
    }
  }
  if (premium !== null && basis !== null) {
    const abs = Math.abs(premium);
    if (abs >= t.premiumPct.warning) {
      const critical = abs >= t.premiumPct.critical;
      const sign = premium >= 0 ? "+" : "-";
      const fired = critical ? t.premiumPct.critical : t.premiumPct.warning;
      signals.push({
        code: premium >= 0 ? "PREMIUM" : "DISCOUNT",
        severity: critical ? "critical" : "warning",
        message: `${sign}${abs.toFixed(2)}% vs ${basisLabel(basis)}, beyond the ±${formatThresholdPct(fired)}% ${
          critical ? "critical" : "warning"
        } threshold`,
        metricValue: premium,
        threshold: fired,
      });
    }
  }

  // Liquidity and activity, both from the pool with the largest liquidity.
  const pool = pickPool(input.pools);
  let ratio: number | null = null;
  if (pool === null) {
    signals.push({
      code: "INSUFFICIENT_DATA",
      severity: "warning",
      message: "no pool liquidity",
    });
  } else {
    const liquidity = pool.liquidityUsd as number;
    if (liquidity < t.liquidityUsd.warning) {
      const critical = liquidity < t.liquidityUsd.critical;
      signals.push({
        code: "THIN_LIQUIDITY",
        severity: critical ? "critical" : "warning",
        message: `Top pool liquidity ${formatUsdCompact(liquidity)} is below the ${formatUsdCompact(
          critical ? t.liquidityUsd.critical : t.liquidityUsd.warning,
        )} ${critical ? "critical" : "warning"} threshold`,
        metricValue: liquidity,
        threshold: critical ? t.liquidityUsd.critical : t.liquidityUsd.warning,
      });
    }
    ratio = calcRatio(pool.volume24hUsd, pool.liquidityUsd);
  }

  // Activity: total 24h volume across all pools, independent of liquidity.
  const totalVolume24hUsd = sumVolume24hUsd(input.pools);
  if (totalVolume24hUsd !== null && totalVolume24hUsd < t.lowActivityVolume24hUsd) {
    signals.push({
      code: "LOW_ACTIVITY",
      severity: "warning",
      message: `24h volume across all pools ${formatUsdCompact(totalVolume24hUsd)} is below the ${formatUsdCompact(
        t.lowActivityVolume24hUsd,
      )} warning threshold`,
      metricValue: totalVolume24hUsd,
      threshold: t.lowActivityVolume24hUsd,
    });
  }

  // Quote.
  if (input.quoteStatus === "NO_ROUTE") {
    signals.push({
      code: "NO_ROUTE",
      severity: "warning",
      message: "no route found for this quote request",
    });
  }
  const quote = input.quote ?? null;
  if (quote !== null && isNum(quote.priceImpactPct)) {
    const impact = quote.priceImpactPct;
    if (impact >= t.priceImpactPct.warning) {
      const critical = impact >= t.priceImpactPct.critical && quote.source !== "indicative";
      signals.push({
        code: "HIGH_PRICE_IMPACT",
        severity: critical ? "critical" : "warning",
        message: `price impact ${impact.toFixed(2)}% (${quote.source} estimate)`,
        metricValue: impact,
        threshold: critical ? t.priceImpactPct.critical : t.priceImpactPct.warning,
      });
    }
  }

  signals.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  // Aggregate state.
  let riskState: RiskState;
  const criticalMissing = signals.some((s) => s.code === "INSUFFICIENT_DATA" && s.severity === "critical");
  if (criticalMissing || (premium === null && pool === null)) {
    riskState = "INSUFFICIENT_DATA";
  } else if (signals.some((s) => s.severity === "critical")) {
    riskState = "ALERT";
  } else if (signals.some((s) => s.severity === "warning")) {
    riskState = "WATCH";
  } else {
    riskState = "NORMAL";
  }

  return {
    underlyingAssetId: input.underlyingAssetId,
    tokenizedListingId: input.tokenizedListingId,
    referencePrice: input.referencePrice,
    onchainPrice: input.onchainPrice,
    pools: input.pools,
    premiumPct: premium,
    premiumBasis: basis,
    volumeLiquidityRatio: ratio,
    riskState,
    signals,
    calculatedAt: input.now.toISOString(),
  };
}
