/**
 * Provider-free domain model. Every observation keeps its source, its source
 * timestamp and its meaning. Staleness is computed from `sourceTimestamp`, never stored.
 */

/** Whether an observation came from a live request or from a recorded real response. */
export type DataMode = "LIVE" | "RECORDED_SNAPSHOT";

export interface UnderlyingAsset {
  id: string;
  symbol: string;
  name: string;
  assetType: "stock" | "etf" | "commodity" | "treasury" | "other";
  currency: "USD" | string;
}

export interface TokenizedListing {
  id: string;
  underlyingAssetId: string;
  issuer: string;
  tokenSymbol: string;
  tokenName: string;
  chain: string;
  contractAddress: string;
  verificationSource: string;
  verifiedAt: string;
  isEligible: boolean;
}

export type ReferencePriceType =
  | "LIVE_TRADFI"
  | "LAST_OFFICIAL_CLOSE"
  | "TOKENIZED_AGGREGATE"
  | "UNAVAILABLE";

export interface PriceSnapshot {
  priceUsd: number | null;
  priceType: ReferencePriceType | "ONCHAIN_TOKEN_PRICE";
  source: string;
  /** ISO timestamp reported by the source, or null when the source gives none. */
  sourceTimestamp: string | null;
  /** ISO timestamp of our request. Never used as the observation time. */
  fetchedAt: string;
  dataMode: DataMode;
}

export interface PoolSnapshot {
  poolAddress: string;
  dexName: string | null;
  chain: string;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceUsd: number | null;
  source: string;
  sourceTimestamp: string | null;
  fetchedAt: string;
  dataMode: DataMode;
}

export interface ExecutionQuote {
  inputMint: string;
  outputMint: string;
  inputAmount: string;
  outputAmount: string | null;
  priceImpactPct: number | null;
  slippageBps: number | null;
  routeSummary: string | null;
  source: "jupiter" | "indicative";
  quotedAt: string;
  expiresAt: string | null;
  dataMode: DataMode;
}

export type RiskState = "NORMAL" | "WATCH" | "ALERT" | "INSUFFICIENT_DATA";

export type RiskSignalCode =
  | "PREMIUM"
  | "DISCOUNT"
  | "THIN_LIQUIDITY"
  | "HIGH_PRICE_IMPACT"
  | "STALE_REFERENCE"
  | "STALE_ONCHAIN_DATA"
  | "LOW_ACTIVITY"
  | "NO_ROUTE"
  | "NO_REFERENCE"
  | "INSUFFICIENT_DATA";

export type RiskSeverity = "info" | "warning" | "critical";

export interface RiskSignal {
  code: RiskSignalCode;
  severity: RiskSeverity;
  message: string;
  metricValue?: number | null;
  threshold?: number | null;
}

export type PremiumBasis = "LIVE_TRADFI" | "LAST_OFFICIAL_CLOSE" | null;

export interface AssetRiskReport {
  underlyingAssetId: string;
  tokenizedListingId: string;
  referencePrice: PriceSnapshot;
  onchainPrice: PriceSnapshot;
  pools: PoolSnapshot[];
  premiumPct: number | null;
  /** The reference type actually used for premiumPct, or null when no premium was computed. */
  premiumBasis: PremiumBasis;
  volumeLiquidityRatio: number | null;
  riskState: RiskState;
  signals: RiskSignal[];
  calculatedAt: string;
}
