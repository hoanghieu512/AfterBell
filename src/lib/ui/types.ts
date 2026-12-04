export type PriceJson = {
  priceUsd: number | null;
  priceType: string;
  source: string;
  sourceTimestamp: string | null;
};

export type PoolJson = {
  poolAddress: string;
  dexName: string | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
};

export type SignalJson = {
  code: string;
  severity: string;
  message: string;
};

export type ReportJson = {
  referencePrice: PriceJson;
  onchainPrice: PriceJson;
  pools: PoolJson[];
  premiumPct: number | null;
  premiumBasis: string | null;
  riskState: string;
  signals: SignalJson[];
};

export type AssetRowJson = {
  listing: {
    id: string;
    issuer: string;
    tokenSymbol: string;
    tokenName: string;
    chain: string;
    contractAddress: string;
  };
  underlying: {
    symbol: string;
  };
  aggregatePrice: PriceJson;
  report: ReportJson;
};

export type TelemetryJson = {
  provider: string;
  endpoint: string;
  ok: boolean;
  reason: string | null;
  httpStatus: number | null;
  dataMode: string | null;
  fetchedAt: string | null;
};

export type MarketSessionJson = {
  phase: string;
  nyDate: string;
  nyTime: string;
  nextTransition: { phase: string; at: string } | null;
  lastRegularClose: string | null;
};

export type AssetsResponseJson = {
  generatedAt: string;
  session: MarketSessionJson;
  /** Instant prices, signals and the headline refer to. Equals `generatedAt` when the server omits it. */
  evaluatedAt: string;
  /** Market session at `evaluatedAt`. Equals `session` when the server omits it. */
  evaluatedSession: MarketSessionJson;
  /** Set when the payload replays a recording. Null for a live response or an older payload. */
  replay: { capturedAt: string } | null;
  rows: AssetRowJson[];
  telemetry: TelemetryJson[];
  snapshotNotice: string | null;
};
