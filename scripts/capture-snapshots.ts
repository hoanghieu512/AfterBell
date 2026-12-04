// Records real CoinMarketCap responses and Finnhub quotes as snapshots for the replay in src/providers.
// Run by a person with network access: AFTERBELL_ENV_DIR=<folder with .env> node scripts/capture-snapshots.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { snapshotKey } from "../src/providers/snapshots/index.ts";
import { buildCmcRequests, toRecordedFinnhubQuote, toRecordedSnapshot } from "../src/server/cmcRequests.ts";

const BASE_URL = "https://pro-api.coinmarketcap.com";
const FINNHUB_BASE_URL = "https://finnhub.io";
const FINNHUB_QUOTE_PATH = "/api/v1/quote";
const PAUSE_MS = 1200;

type Registry = {
  underlyingAssets: { id: string; symbol: string; rwaId: number }[];
  listings: { mint: string; underlyingAssetId: string }[];
};

const envDir = process.env["AFTERBELL_ENV_DIR"];
if (typeof envDir === "string" && envDir.trim() !== "") {
  const envFile = path.join(envDir.trim(), ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

const apiKey = (process.env["CMC_API_KEY"] ?? "").trim();
if (apiKey === "") {
  console.error("CMC_API_KEY is not set. Set it, or point AFTERBELL_ENV_DIR to a folder with a .env file.");
  process.exit(1);
}
const finnhubKey = (process.env["FINNHUB_API_KEY"] ?? "").trim();

const repoRoot = path.join(import.meta.dirname, "..");
const registry = JSON.parse(
  readFileSync(path.join(repoRoot, "src", "registry", "assets.json"), "utf8"),
) as Registry;
const requests = buildCmcRequests(
  registry.listings.map((l) => ({ contractAddress: l.mint })),
  registry.underlyingAssets.map((a) => a.rwaId),
);

// One Finnhub quote per unique underlying asset of the registry listings.
const finnhubSymbols = [...new Set(registry.listings.map((l) => l.underlyingAssetId))].map((id) => {
  const asset = registry.underlyingAssets.find((a) => a.id === id);
  return asset === undefined ? id : asset.symbol;
});

const cmcDir = path.join(repoRoot, "data", "snapshots", "cmc");
const finnhubDir = path.join(repoRoot, "data", "snapshots", "finnhub");
mkdirSync(cmcDir, { recursive: true });
mkdirSync(finnhubDir, { recursive: true });

const total = requests.length + finnhubSymbols.length;
let captured = 0;
let calls = 0;

/** Waits between all calls, whichever provider they go to. */
async function pauseBetweenCalls(): Promise<void> {
  if (calls > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  calls++;
}

for (const req of requests) {
  await pauseBetweenCalls();
  const url = `${BASE_URL}${req.path}?${new URLSearchParams(req.params).toString()}`;
  const started = Date.now();
  const fetchedAt = new Date(started).toISOString();
  let status = 0;
  let body = "";
  try {
    const res = await fetch(url, {
      headers: { "X-CMC_PRO_API_KEY": apiKey, Accept: "application/json" },
    });
    status = res.status;
    body = await res.text();
  } catch {
    console.log(`skip ${req.path}: network error`);
    continue;
  }
  const snapshot = toRecordedSnapshot({
    name: snapshotKey(req.path, req.params),
    url,
    status,
    fetchedAt,
    ms: Date.now() - started,
    body,
    apiKey,
  });
  if (snapshot === null) {
    console.log(`skip ${req.path}: HTTP ${status}`);
    continue;
  }
  const key = snapshotKey(req.path, req.params);
  writeFileSync(path.join(cmcDir, `${key}.json`), `${JSON.stringify(snapshot, null, 1)}\n`);
  console.log(`ok ${req.path} -> ${key}.json (HTTP ${status})`);
  captured++;
}

if (finnhubKey === "") {
  console.log("skip finnhub: FINNHUB_API_KEY missing");
} else {
  for (const symbol of finnhubSymbols) {
    await pauseBetweenCalls();
    const params = { symbol };
    const url = `${FINNHUB_BASE_URL}${FINNHUB_QUOTE_PATH}?${new URLSearchParams(params).toString()}`;
    const started = Date.now();
    const fetchedAt = new Date(started).toISOString();
    let status = 0;
    let body = "";
    try {
      const res = await fetch(url, {
        headers: { "X-Finnhub-Token": finnhubKey, Accept: "application/json" },
      });
      status = res.status;
      body = await res.text();
    } catch {
      console.log(`skip ${symbol}: network error`);
      continue;
    }
    const key = snapshotKey(FINNHUB_QUOTE_PATH, params);
    const snapshot = toRecordedFinnhubQuote({
      name: key,
      url,
      status,
      fetchedAt,
      ms: Date.now() - started,
      body,
      apiKey: finnhubKey,
    });
    if (snapshot === null) {
      console.log(`skip ${symbol}: HTTP ${status} or no valid quote`);
      continue;
    }
    writeFileSync(path.join(finnhubDir, `${key}.json`), `${JSON.stringify(snapshot, null, 1)}\n`);
    console.log(`ok ${symbol} -> ${key}.json (HTTP ${status})`);
    captured++;
  }
}

console.log(`captured ${captured} of ${total}`);
process.exit(captured === total ? 0 : 2);
