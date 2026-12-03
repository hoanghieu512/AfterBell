import { describe, expect, it } from "vitest";
import { getListing, LISTINGS, UNDERLYING_ASSETS } from "..";

describe("registry", () => {
  it("has three eligible Solana listings", () => {
    expect(LISTINGS).toHaveLength(3);
    for (const listing of LISTINGS) {
      expect(listing.chain).toBe("solana");
      expect(listing.isEligible).toBe(true);
      expect(listing.verifiedAt).toBe("2026-12-03");
    }
  });

  it("has unique ids and mints", () => {
    expect(new Set(LISTINGS.map((l) => l.id)).size).toBe(LISTINGS.length);
    expect(new Set(LISTINGS.map((l) => l.contractAddress)).size).toBe(LISTINGS.length);
  });

  it("links every listing to an existing underlying asset", () => {
    const ids = new Set(UNDERLYING_ASSETS.map((a) => a.id));
    for (const listing of LISTINGS) expect(ids.has(listing.underlyingAssetId)).toBe(true);
  });

  it("looks listings up by id", () => {
    expect(getListing("NVDAon")?.cmcCryptoId).toBe(38093);
    expect(getListing("AAPLx")?.contractAddress).toBe("XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp");
    expect(getListing("unknown")).toBeUndefined();
  });

  it("carries CMC RWA ids on the underlying assets", () => {
    expect(UNDERLYING_ASSETS.find((a) => a.id === "AAPL")?.rwaId).toBe(3);
    expect(UNDERLYING_ASSETS.find((a) => a.id === "NVDA")?.rwaId).toBe(2);
  });
});
