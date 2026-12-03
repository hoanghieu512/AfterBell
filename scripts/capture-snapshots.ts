// Records real CoinMarketCap responses as snapshots for the fallback in src/providers/snapshots.
// Run by a person with network access: AFTERBELL_ENV_DIR=<folder with .env> node scripts/capture-snapshots.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { snapshotKey } from "../src/providers/snapshots/index.ts";
import { buildCmcRequests, toRecordedSnapshot } from "../src/server/cmcRequests.ts";

const BASE_URL = "https://pro-api.coinmarketcap.com";
const PAUSE_MS = 1200;

type Registry = {
  underlyingAssets: { rwaId: number }[];
  listings: { mint: string }[];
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

const repoRoot = path.join(import.meta.dirname, "..");
const registry = JSON.parse(
  readFileSync(path.join(repoRoot, "src", "registry", "assets.json"), "utf8"),
) as Registry;
const requests = buildCmcRequests(
  registry.listings.map((l) => ({ contractAddress: l.mint })),
  registry.underlyingAssets.map((a) => a.rwaId),
);

const outDir = path.join(repoRoot, "data", "snapshots", "cmc");
mkdirSync(outDir, { recursive: true });

let captured = 0;
for (let i = 0; i < requests.length; i++) {
  const req = requests[i]!;
  if (i > 0) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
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
  writeFileSync(path.join(outDir, `${key}.json`), `${JSON.stringify(snapshot, null, 1)}\n`);
  console.log(`ok ${req.path} -> ${key}.json (HTTP ${status})`);
  captured++;
}

console.log(`captured ${captured} of ${requests.length}`);
process.exit(captured === requests.length ? 0 : 2);
