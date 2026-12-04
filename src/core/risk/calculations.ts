function isUsable(n: number | null): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** Returns ((onchain / reference) - 1) * 100, or null when either input is null, not finite or <= 0. */
export function premiumPct(onchain: number | null, reference: number | null): number | null {
  if (!isUsable(onchain) || !isUsable(reference)) return null;
  if (onchain <= 0 || reference <= 0) return null;
  return (onchain / reference - 1) * 100;
}

/** Returns volume / liquidity, or null when an input is null or not finite, liquidity <= 0 or volume < 0. */
export function volumeLiquidityRatio(volume: number | null, liquidity: number | null): number | null {
  if (!isUsable(volume) || !isUsable(liquidity)) return null;
  if (liquidity <= 0 || volume < 0) return null;
  return volume / liquidity;
}

/** Formats a USD amount compactly: $950, $21.1K, $2.54M, $1.20B. Negative or non-finite input gives "N/A". */
export function formatUsdCompact(n: number): string {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "N/A";
  const whole = Math.round(n);
  if (whole < 1000) return `$${whole}`;
  const thousands = Math.round((n / 1e3) * 10) / 10;
  if (thousands < 1000) return `$${thousands.toFixed(1).replace(/\.0$/, "")}K`;
  const millions = Math.round((n / 1e6) * 100) / 100;
  if (n < 1e9 && millions < 1000) return `$${millions.toFixed(2)}M`;
  return `$${(n / 1e9).toFixed(2)}B`;
}

/** Formats a percent threshold with up to two decimals and no trailing zeros: 3, 1.5, 0.25. */
export function formatThresholdPct(n: number): string {
  return String(Number(n.toFixed(2)));
}

/** Returns the age in seconds of a timestamp at `now`. Null if unparseable; future timestamps clamp to 0. */
export function ageSeconds(sourceTimestamp: string | null, now: Date): number | null {
  if (sourceTimestamp === null) return null;
  const then = Date.parse(sourceTimestamp);
  const current = now.getTime();
  if (Number.isNaN(then) || Number.isNaN(current)) return null;
  return Math.max(0, (current - then) / 1000);
}
