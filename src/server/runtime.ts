import path from "node:path";
import { readServerEnv, type ServerEnv } from "../lib/env/serverEnv";
import { createCmcClient, type CmcClient } from "../providers/cmc/client";
import {
  createFinnhubReferenceProvider,
  type FinnhubReferenceProvider,
} from "../providers/finnhub/reference";
import { createFileSnapshotStore } from "../providers/snapshots";
import { buildAssetReport, buildAssetReports, type AssetsResponse } from "./assetReports";
import { createCachingFetch } from "./cachingFetch";

const CMC_TTL_MS = 60_000;
const FINNHUB_TTL_MS = 30_000;

/** Returns the cache TTL for a URL by upstream host; 0 disables caching. */
function ttlMsFor(url: string): number {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return 0;
  }
  if (host === "pro-api.coinmarketcap.com") return CMC_TTL_MS;
  if (host === "finnhub.io") return FINNHUB_TTL_MS;
  return 0;
}

// Module-level singletons: one HTTP cache and one snapshot store for the whole server process.
const cache = createCachingFetch(
  (url, init) => fetch(url, { ...init, cache: "no-store" }),
  { ttlMsFor },
);
const snapshots = createFileSnapshotStore(path.join(process.cwd(), "data", "snapshots", "cmc"));
const finnhubSnapshots = createFileSnapshotStore(path.join(process.cwd(), "data", "snapshots", "finnhub"));

type Providers = {
  env: ServerEnv;
  cmc: CmcClient;
  finnhub: FinnhubReferenceProvider;
  cmcReplay: CmcClient;
};
let providers: Providers | null = null;

/** Reads the environment and returns providers; they are rebuilt only when a relevant variable changed. */
function getProviders(): Providers {
  const env = readServerEnv();
  const current = providers;
  if (
    current !== null &&
    current.env.cmcApiKey === env.cmcApiKey &&
    current.env.finnhubApiKey === env.finnhubApiKey &&
    current.env.cmcDataMode === env.cmcDataMode
  ) {
    return current;
  }
  providers = {
    env,
    cmc: createCmcClient({
      apiKey: env.cmcApiKey,
      mode: env.cmcDataMode,
      fetchImpl: cache.fetch,
      snapshots,
    }),
    finnhub: createFinnhubReferenceProvider({
      apiKey: env.finnhubApiKey,
      fetchImpl: cache.fetch,
      snapshots: finnhubSnapshots,
    }),
    cmcReplay: createCmcClient({
      apiKey: env.cmcApiKey,
      mode: "snapshot",
      fetchImpl: cache.fetch,
      snapshots,
    }),
  };
  return providers;
}

/** Builds the risk report for every registry listing. */
export function getAssetsResponse(now: Date = new Date()): Promise<AssetsResponse> {
  const p = getProviders();
  return buildAssetReports({ now, ...p, cachedAt: cache.cachedAt });
}

/** Builds the risk report for one listing id, or null when the id is unknown. */
export function getAssetResponse(id: string, now: Date = new Date()): Promise<AssetsResponse | null> {
  const p = getProviders();
  return buildAssetReport(id, { now, ...p, cachedAt: cache.cachedAt });
}
