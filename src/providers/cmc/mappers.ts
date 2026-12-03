import type { DataMode, PoolSnapshot, PriceSnapshot } from "../../core/models";

type Meta = { fetchedAt: string; dataMode: DataMode };
type Obj = Record<string, unknown>;

/** Narrows a value to a plain object, or null. */
function asObj(value: unknown): Obj | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : null;
}

/** Converts a number or a non-empty numeric string to a number, else NaN. */
function toNum(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return Number.NaN;
}

/** Returns the value when it is a string, else null. */
function strOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Finds the rwa asset with the given id in a quotes response, or null. */
function findAsset(body: unknown, rwaId: number): Obj | null {
  const data = asObj(asObj(body)?.["data"]);
  const assets = data?.["rwa_assets"];
  if (!Array.isArray(assets)) return null;
  for (const item of assets) {
    const asset = asObj(item);
    if (asset !== null && toNum(asset["rwa_id"]) === rwaId) return asset;
  }
  return null;
}

/** Returns the number when it is finite and greater than zero, else null. */
function positiveOrNull(value: unknown): number | null {
  const n = toNum(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Maps one token price from a CMC RWA quotes response; a missing asset or token gives a null price. */
export function mapTokenPriceFromQuotes(
  body: unknown,
  rwaId: number,
  cryptoId: number,
  meta: Meta,
): PriceSnapshot {
  const asset = findAsset(body, rwaId);
  let token: Obj | null = null;
  const tokens = asset?.["tokens"];
  if (Array.isArray(tokens)) {
    for (const item of tokens) {
      const t = asObj(item);
      if (t !== null && toNum(t["crypto_id"]) === cryptoId) {
        token = t;
        break;
      }
    }
  }
  return {
    priceUsd: token === null ? null : positiveOrNull(token["price"]),
    priceType: "ONCHAIN_TOKEN_PRICE",
    source: "CoinMarketCap RWA quotes",
    // The asset-level last_updated is the only timestamp CMC gives; tokens carry none.
    sourceTimestamp: asset === null || token === null ? null : strOrNull(asset["last_updated"]),
    fetchedAt: meta.fetchedAt,
    dataMode: meta.dataMode,
  };
}

/** Maps the average tokenized price of an RWA asset; shown for context and never used as a premium reference. */
export function mapAggregatePrice(body: unknown, rwaId: number, meta: Meta): PriceSnapshot {
  const asset = findAsset(body, rwaId);
  return {
    priceUsd: asset === null ? null : positiveOrNull(asset["average_tokenized_price"]),
    priceType: "TOKENIZED_AGGREGATE",
    source: "CoinMarketCap RWA quotes",
    // The asset-level last_updated is the only timestamp CMC gives.
    sourceTimestamp: asset === null ? null : strOrNull(asset["last_updated"]),
    fetchedAt: meta.fetchedAt,
    dataMode: meta.dataMode,
  };
}

/** Maps CMC DEX pools that contain the mint, sorted by liquidity descending with unknown liquidity last. */
export function mapPoolsFromDex(body: unknown, mint: string, meta: Meta): PoolSnapshot[] {
  const data = asObj(body)?.["data"];
  if (!Array.isArray(data)) return [];
  const pools: PoolSnapshot[] = [];
  for (const item of data) {
    const pool = asObj(item);
    if (pool === null) continue;
    const t0 = asObj(pool["t0"]);
    const t1 = asObj(pool["t1"]);
    if (t0?.["addr"] !== mint && t1?.["addr"] !== mint) continue;
    const poolAddress = strOrNull(pool["addr"]);
    if (poolAddress === null) continue;
    const volume = toNum(pool["v24"]);
    pools.push({
      poolAddress,
      dexName: strOrNull(pool["exn"]),
      chain: "solana",
      // CMC reports "0" when liquidity is unknown, so zero maps to null.
      liquidityUsd: positiveOrNull(pool["liqUsd"]),
      volume24hUsd: Number.isFinite(volume) && volume >= 0 ? volume : null,
      priceUsd: null,
      source: "CoinMarketCap DEX",
      // CMC gives no source timestamp for pools; the observation time is the fetch time.
      sourceTimestamp: meta.fetchedAt,
      fetchedAt: meta.fetchedAt,
      dataMode: meta.dataMode,
    });
  }
  return pools.sort((a, b) => {
    if (a.liquidityUsd === null && b.liquidityUsd === null) return 0;
    if (a.liquidityUsd === null) return 1;
    if (b.liquidityUsd === null) return -1;
    return b.liquidityUsd - a.liquidityUsd;
  });
}

/** Returns the Solana contract address of a token from a CMC cryptocurrency info response, or null. */
export function mapSolanaMint(body: unknown, cryptoId: number): string | null {
  const data = asObj(asObj(body)?.["data"]);
  const entry = asObj(data?.[String(cryptoId)]);
  const contracts = entry?.["contract_address"];
  if (!Array.isArray(contracts)) return null;
  for (const item of contracts) {
    const contract = asObj(item);
    if (asObj(contract?.["platform"])?.["name"] === "Solana") {
      return strOrNull(contract?.["contract_address"]);
    }
  }
  return null;
}
