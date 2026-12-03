import { describe, expect, it } from "vitest";
import quotesJson from "../../__fixtures__/cmc-quotes.json";
import infoJson from "../../__fixtures__/cmc-crypto-info.json";
import poolsAJson from "../../__fixtures__/cmc-dex-pools-a.json";
import {
  mapAggregatePrice,
  mapPoolsFromDex,
  mapSolanaMint,
  mapTokenPriceFromQuotes,
} from "../mappers";

const quotes: unknown = JSON.parse(quotesJson.body);
const info: unknown = JSON.parse(infoJson.body);
const poolsA: unknown = JSON.parse(poolsAJson.body);

const AAPLX_MINT = "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp";
const FETCHED_AT = "2026-12-03T15:46:34Z";
const meta = { fetchedAt: FETCHED_AT, dataMode: "RECORDED_SNAPSHOT" } as const;

describe("mapTokenPriceFromQuotes", () => {
  it("maps the AAPLx price with the asset last_updated as source timestamp", () => {
    const snap = mapTokenPriceFromQuotes(quotes, 3, 36994, meta);
    expect(snap.priceUsd).toBeCloseTo(345.21, 1);
    expect(snap.priceType).toBe("ONCHAIN_TOKEN_PRICE");
    expect(snap.source).toBe("CoinMarketCap RWA quotes");
    expect(snap.sourceTimestamp).toBe("2026-12-03T15:46:13.048Z");
    expect(snap.fetchedAt).toBe(FETCHED_AT);
    expect(snap.dataMode).toBe("RECORDED_SNAPSHOT");
  });

  it("finds NVDAon by crypto id 38093", () => {
    const snap = mapTokenPriceFromQuotes(quotes, 2, 38093, meta);
    expect(snap.priceUsd).toBeCloseTo(148.61, 1);
    expect(snap.sourceTimestamp).toBe("2026-12-03T15:46:13.044Z");
  });

  it("gives a null price and timestamp for an unknown crypto id", () => {
    const snap = mapTokenPriceFromQuotes(quotes, 3, 999999, meta);
    expect(snap.priceUsd).toBeNull();
    expect(snap.sourceTimestamp).toBeNull();
  });

  it("gives a null price and timestamp for an unknown rwa id", () => {
    const snap = mapTokenPriceFromQuotes(quotes, 12345, 36994, meta);
    expect(snap.priceUsd).toBeNull();
    expect(snap.sourceTimestamp).toBeNull();
  });

  it("gives a null price when the token price is null", () => {
    expect(mapTokenPriceFromQuotes(quotes, 3, 28624, meta).priceUsd).toBeNull();
  });

  it("gives a null price for a malformed body", () => {
    expect(mapTokenPriceFromQuotes("nope", 3, 36994, meta).priceUsd).toBeNull();
  });
});

describe("mapAggregatePrice", () => {
  it("uses the TOKENIZED_AGGREGATE price type and the average tokenized price", () => {
    const snap = mapAggregatePrice(quotes, 3, meta);
    expect(snap.priceType).toBe("TOKENIZED_AGGREGATE");
    expect(snap.priceUsd).toBeCloseTo(344.09, 1);
    expect(snap.sourceTimestamp).toBe("2026-12-03T15:46:13.048Z");
  });

  it("gives a null price for an unknown asset", () => {
    const snap = mapAggregatePrice(quotes, 999, meta);
    expect(snap.priceUsd).toBeNull();
    expect(snap.sourceTimestamp).toBeNull();
  });
});

describe("mapPoolsFromDex", () => {
  const pools = mapPoolsFromDex(poolsA, AAPLX_MINT, meta);

  it("returns only pools that contain the mint", () => {
    expect(pools.length).toBeGreaterThan(0);
    const raw = (poolsA as { data: Array<{ addr: string; t0: { addr: string }; t1: { addr: string } }> }).data;
    for (const pool of pools) {
      const source = raw.find((r) => r.addr === pool.poolAddress);
      expect([source?.t0.addr, source?.t1.addr]).toContain(AAPLX_MINT);
    }
  });

  it("drops pools that do not contain the mint", () => {
    const body = {
      data: [
        { addr: "p1", t0: { addr: "A" }, t1: { addr: "B" }, liqUsd: "10", v24: "1" },
        { addr: "p2", t0: { addr: "A" }, t1: { addr: "M" }, liqUsd: "20", v24: "1" },
      ],
    };
    expect(mapPoolsFromDex(body, "M", meta).map((p) => p.poolAddress)).toEqual(["p2"]);
  });

  it("maps unknown liquidity (reported as 0 or absent) to null", () => {
    const unknown = pools.filter((p) => p.poolAddress.startsWith("72b50d9b"));
    expect(unknown).toHaveLength(1);
    expect(unknown[0]?.liquidityUsd).toBeNull();
    expect(pools.filter((p) => p.liquidityUsd === null).length).toBe(3);
  });

  it("sorts by liquidity descending with the largest pool first", () => {
    expect(pools[0]?.liquidityUsd).toBeCloseTo(308710.72, 0);
    expect(pools[0]?.dexName).toBe("Raydium (CLMM)");
    const known = pools.map((p) => p.liquidityUsd).filter((l): l is number => l !== null);
    expect([...known].sort((a, b) => b - a)).toEqual(known);
    expect(pools.slice(-3).every((p) => p.liquidityUsd === null)).toBe(true);
  });

  it("fills source, chain, timestamps and mode", () => {
    const first = pools[0];
    expect(first?.chain).toBe("solana");
    expect(first?.source).toBe("CoinMarketCap DEX");
    expect(first?.priceUsd).toBeNull();
    expect(first?.sourceTimestamp).toBe(FETCHED_AT);
    expect(first?.fetchedAt).toBe(FETCHED_AT);
    expect(first?.dataMode).toBe("RECORDED_SNAPSHOT");
    expect(first?.volume24hUsd).toBeCloseTo(132629.44, 1);
  });

  it("returns a null dex name when exn is absent", () => {
    expect(pools.some((p) => p.dexName === null)).toBe(true);
  });

  it("returns an empty list for a malformed body", () => {
    expect(mapPoolsFromDex({ nope: true }, AAPLX_MINT, meta)).toEqual([]);
  });
});

describe("mapSolanaMint", () => {
  it("returns the three registry mints from the recorded info response", () => {
    expect(mapSolanaMint(info, 36994)).toBe("XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp");
    expect(mapSolanaMint(info, 36992)).toBe("Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh");
    expect(mapSolanaMint(info, 38093)).toBe("gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo");
  });

  it("returns null for an unknown id", () => {
    expect(mapSolanaMint(info, 1)).toBeNull();
  });
});
