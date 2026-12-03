import type { TokenizedListing, UnderlyingAsset } from "../core/models";
import data from "./assets.json";

type RawListing = Omit<TokenizedListing, "contractAddress"> & { mint: string; cmcCryptoId: number };

/** Verified underlying assets with their CMC RWA ids. */
export const UNDERLYING_ASSETS: (UnderlyingAsset & { rwaId: number })[] = data.underlyingAssets.map(
  (a) => ({
    id: a.id,
    symbol: a.symbol,
    name: a.name,
    assetType: a.assetType as UnderlyingAsset["assetType"],
    currency: a.currency,
    rwaId: a.rwaId,
  }),
);

/** Verified tokenized listings; contractAddress is the Solana mint. */
export const LISTINGS: (TokenizedListing & { cmcCryptoId: number })[] = (
  data.listings as RawListing[]
).map(({ mint, cmcCryptoId, ...rest }) => ({ ...rest, contractAddress: mint, cmcCryptoId }));

/** Returns the listing with the given id, or undefined when it is not in the registry. */
export function getListing(id: string): (TokenizedListing & { cmcCryptoId: number }) | undefined {
  return LISTINGS.find((l) => l.id === id);
}
