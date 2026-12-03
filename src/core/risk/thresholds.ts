/**
 * Configurable risk thresholds. Every default is an initial choice for this
 * product, not a universal financial rule. Tune per asset class and venue.
 */
export type RiskThresholds = {
  /** Absolute premium or discount versus the reference, in percent. */
  premiumPct: { warning: number; critical: number };
  /** Pool liquidity in USD. Signals fire when liquidity is strictly below the value. */
  liquidityUsd: { warning: number; critical: number };
  /** Quote price impact in percent. Signals fire at or above the value. */
  priceImpactPct: { warning: number; critical: number };
  /** Warning when 24h volume in USD is strictly below the value. */
  lowActivityVolume24hUsd: number;
  /** On-chain data is stale when its age in seconds is strictly greater than the value. */
  onchainStaleAfterSeconds: number;
  /** A live TradFi reference is stale when its age in seconds is strictly greater than the value. */
  liveTradfiStaleAfterSeconds: number;
};

export const DEFAULT_THRESHOLDS: RiskThresholds = {
  // Initial, non-universal choice: 1% warning, 3% critical.
  premiumPct: { warning: 1.0, critical: 3.0 },
  // Initial, non-universal choice: below 250k USD warning, below 50k USD critical.
  liquidityUsd: { warning: 250_000, critical: 50_000 },
  // Initial, non-universal choice: 1% warning, 3% critical.
  priceImpactPct: { warning: 1.0, critical: 3.0 },
  // Initial, non-universal choice: below 10k USD of 24h volume.
  lowActivityVolume24hUsd: 10_000,
  // Initial, non-universal choice: 5 minutes.
  onchainStaleAfterSeconds: 300,
  // Initial, non-universal choice: 2 minutes.
  liveTradfiStaleAfterSeconds: 120,
};
