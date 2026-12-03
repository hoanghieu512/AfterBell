# AfterBell

Off-hours pricing and liquidity monitor for tokenized stocks.

## Local setup

1. Run `npm ci`.
2. Copy `.env.example` to a secrets folder outside this repository and name the copy `.env`. Fill in the keys there.
3. Set `AFTERBELL_ENV_DIR` in your shell to that folder. The folder must contain a file named `.env`.
4. Run `npm run dev`.
5. Run `npm test`.
6. Run `npm run typecheck`.

API keys never go inside the repository folder.

## API

- `GET /api/market-session` returns the current NYSE session state.
- `GET /api/assets` returns a risk report for every registry listing, with per-endpoint telemetry.
- `GET /api/assets/[id]/report` returns the report for one listing id, or 404 with `{ "error": "unknown asset" }`.

All responses are sent with `Cache-Control: no-store`. Upstream calls go through a small in-memory TTL cache (60 s for CoinMarketCap, 30 s for Finnhub).

## Snapshots for the judging period

Live CoinMarketCap Startup-tier access ends at submission close (09 Dec 2026 23:59 UTC). To keep the app working during judging, capture real API responses beforehand and ship them with the app.

1. Put `CMC_API_KEY` in the `.env` file inside your secrets folder.
2. Run `AFTERBELL_ENV_DIR=/path/to/secrets-folder node scripts/capture-snapshots.ts` from the repository root.
3. The script writes one file per request to `data/snapshots/cmc/`. A file is written only for HTTP 200 with CMC error code 0, and the key is redacted from the body. An existing file is kept when a call fails.
4. Commit the files. `next.config.ts` includes `data/snapshots` in the bundle of the API routes.

`CMC_DATA_MODE` controls where CoinMarketCap data comes from:

- `auto` (default): call CMC live, and use the recorded snapshot when the plan is restricted or no key is set.
- `live`: call CMC live only.
- `snapshot`: read recorded snapshots only, with no network call to CMC.
