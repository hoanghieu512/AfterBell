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

/** Returns the age in seconds of a timestamp at `now`. Null if unparseable; future timestamps clamp to 0. */
export function ageSeconds(sourceTimestamp: string | null, now: Date): number | null {
  if (sourceTimestamp === null) return null;
  const then = Date.parse(sourceTimestamp);
  const current = now.getTime();
  if (Number.isNaN(then) || Number.isNaN(current)) return null;
  return Math.max(0, (current - then) / 1000);
}
