# AfterBell

**When the closing bell rings, tokenized stocks keep trading.**

AfterBell is an off-hours pricing and liquidity monitor for tokenized stocks on Solana. It shows the New York session clock, compares each token's on-chain price with a valid TradFi reference (live price during the regular session, last official close otherwise), and explains in plain signals whether the price gap and the pool liquidity look normal. Tokenized prices and DEX pool data come from the CoinMarketCap API. Track: Real World Assets.

- Live demo: https://afterbell-monitor.vercel.app
- Demo video: https://youtu.be/V4_0tlNUIjU
- X post: https://x.com/lavopavden/status/2130654809141494079

![AfterBell replaying data recorded on 04 Dec 2026 14:15 UTC, pre-market](docs/screenshots/dashboard-replay-premarket.png)

## The problem

US stocks trade on NYSE for 6.5 hours a day. Their tokenized versions trade 24/7 on Solana.

After the bell, nobody tells you whether the token price still means anything. The last official close gets older every hour, the token keeps moving, and a stale close shown as if it were live misleads the reader.

## What AfterBell shows

- NY session clock and phase: overnight closed, pre-market, regular, after-hours, weekend or market holiday, with a countdown to the next phase and the time since the last bell. The NYSE holiday and early-close calendar covers 2026 and 2027 (`src/core/calendar/nyse.ts`). Dates outside that range give session UNKNOWN.
- Premium or discount of the on-chain price against a valid reference only. The reference is the live price during the regular session and the last official close in all other phases. The tokenized aggregate price from CoinMarketCap is shown for context and is never used as a reference.
- Liquidity and activity: top pool liquidity, and 24h volume across all pools.
- Explainable signals and four states: NORMAL, WATCH, ALERT, INSUFFICIENT_DATA. Every signal carries a message that names the number and the threshold.
- An indicative liquidity check: an order size ($1K, $5K, $10K or a typed amount) shown as a share of the largest pool's liquidity. It is labeled indicative and is not an executable quote.
- A telemetry footer that lists every upstream call (provider, endpoint, status, LIVE or SNAPSHOT, age).

![AfterBell with live data during the NYSE regular session](docs/screenshots/dashboard-live-regular.png)

## Observed case: NVDA, 04 Dec 2026

This is one morning of real recorded data. It is an observation, not a prediction claim.

- At 09:15 ET (14:15 UTC), in the pre-market, NVDAx traded on Solana at $140.28.
- NVDA's official close on Thursday was $150.57, so NVDAx was 6.83% below it. AfterBell showed ALERT with a DISCOUNT signal.
- When NYSE opened, Finnhub's live NVDA price at 09:55 ET was $139.66.
- The tokenized stock had already priced most of the move before the opening bell.

The recorded responses behind this case are committed in `data/snapshots/` (see "Judging period" below).

## How the CoinMarketCap API is used

All CoinMarketCap calls are `GET` requests to `https://pro-api.coinmarketcap.com` with the key in the `X-CMC_PRO_API_KEY` header. The key never appears in a URL, in telemetry or in a recorded file.

| Endpoint | Params | Fields used | Where in code | Credits |
| --- | --- | --- | --- | --- |
| `/v5/real-world-assets/quotes/latest` | `rwa_id` = comma-separated RWA ids of the registry (`2,3`) | `data.rwa_assets[].rwa_id`, `tokens[].crypto_id`, `tokens[].price`, `average_tokenized_price`, `last_updated`, `status.error_code` | Request: `src/server/cmcRequests.ts`. Client: `src/providers/cmc/client.ts`. Mapping: `src/providers/cmc/mappers.ts` (`mapTokenPriceFromQuotes`, `mapAggregatePrice`). Call site: `src/server/assetReports.ts` | 1 per call, 1 call per refresh for all assets |
| `/v1/dex/token/pools` | `platform=solana`, `address` = token mint | `data[].addr`, `exn`, `liqUsd`, `v24`, `t0.addr`, `t1.addr`, `status.error_code` | Request: `src/server/cmcRequests.ts`. Client: `src/providers/cmc/client.ts`. Mapping: `src/providers/cmc/mappers.ts` (`mapPoolsFromDex`). Call site: `src/server/assetReports.ts` | 1 per call, 1 call per listing per refresh (3 listings) |
| `/v5/real-world-assets/map` | Not called at runtime | Used once in the feasibility spike to find the RWA ids (NVDA 2, AAPL 3) | Result stored as `rwaId` in `src/registry/assets.json` | Spike only |
| `/v2/cryptocurrency/info` | Not called at runtime | Used once in the feasibility spike to read Solana contract addresses of CMC ids 36994 (AAPLx), 36992 (NVDAx) and 38093 (NVDAon) | Result stored as `mint` in `src/registry/assets.json` | Spike only |

Each dashboard refresh makes 4 CoinMarketCap calls (1 quotes call for all assets, 1 DEX pools call per listing) at 1 credit each. Responses are cached in memory for 60 s (`src/server/runtime.ts`), and the UI polls every 60 s (`src/components/Dashboard.tsx`).

Error handling is in `classifyCmcResponse` (`src/providers/cmc/client.ts`). Error code 1006 is treated as a restricted plan, HTTP 429 and codes 1008 to 1011 as rate limiting. Only HTTP 200 with error code 0 or no error code counts as success.

### Proof of real API calls

**Telemetry footer.** Every call appears at the bottom of the dashboard with provider, endpoint, HTTP status, mode (LIVE or SNAPSHOT) and age. `src/components/TelemetryFooter.tsx` renders it from the `telemetry` array of the API response.

**`telemetry` in `GET /api/assets`.** Field names come from `EndpointTelemetry` in `src/server/assetReports.ts`. The values below are an example, not a recorded response.

```json
"telemetry": [
  {
    "provider": "CoinMarketCap",
    "endpoint": "/v5/real-world-assets/quotes/latest (all assets)",
    "ok": true,
    "reason": null,
    "httpStatus": 200,
    "dataMode": "LIVE",
    "fetchedAt": "2026-12-04T14:15:21.479Z",
    "cacheAgeSeconds": 12.4
  },
  {
    "provider": "CoinMarketCap",
    "endpoint": "/v1/dex/token/pools (NVDAx)",
    "ok": true,
    "reason": null,
    "httpStatus": 200,
    "dataMode": "LIVE",
    "fetchedAt": "2026-12-04T14:15:25.793Z",
    "cacheAgeSeconds": 8.1
  },
  {
    "provider": "Finnhub",
    "endpoint": "/api/v1/quote (NVDA)",
    "ok": true,
    "reason": null,
    "httpStatus": null,
    "dataMode": "LIVE",
    "fetchedAt": "2026-12-04T14:15:32.065Z",
    "cacheAgeSeconds": 0
  }
]
```

**Recorded real responses.** The folder `data/snapshots/cmc/` holds the real CoinMarketCap responses captured by `scripts/capture-snapshots.ts`:

- `v5_real-world-assets_quotes_latest__rwa_id-2-3.json`
- `v1_dex_token_pools__address-XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp_platform-solana.json` (AAPLx)
- `v1_dex_token_pools__address-Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh_platform-solana.json` (NVDAx)
- `v1_dex_token_pools__address-gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo_platform-solana.json` (NVDAon)

The quotes file has `meta.fetchedAt` `2026-12-04T14:15:21.479Z` and `meta.status` 200. Its body contains `rwa_assets[].average_tokenized_price`, `tokens[].price` (NVDAx, `crypto_id` 36992: 140.2828128923263), `last_updated` (`2026-12-04T14:15:11.996Z`) and `status.credit_count` (1). The NVDAx pools file contains `v24`, `liqUsd`, `exn` (for example `Raydium (CLMM)`), `t0` and `t1`. Finnhub quotes are in `data/snapshots/finnhub/`.

## What the API enabled, and its limits

The RWA quotes endpoint gave one call that covers every monitored stock, with a price per token and the issuer. The DEX pools endpoint gave pool liquidity and 24h volume per mint, which is what the liquidity and activity checks need. The limits below are what building on them showed.

- The RWA quotes endpoint gives tokenized prices but no timestamp per token and no TradFi price. The `tradfi_markets` field is exchange metadata only. The TradFi reference therefore comes from Finnhub.
- The only timestamp in the quotes response is `last_updated` on the asset. AfterBell uses it as the on-chain price time (`src/providers/cmc/mappers.ts`).
- DEX pool rows have no pool price and no timestamp. On-chain pool observations are stamped with the fetch time ("observed at fetch").
- Some pools report liquidity `"0"`. AfterBell treats that as unknown, not as zero.
- Indexed pool liquidity is not executable liquidity. This is why the liquidity check is labeled indicative.
- Rate and credit limits observed on the hackathon Startup key: 600 requests per minute and 450,000 credits per month.
- Finnhub's free tier is for non-commercial use. This project is a hackathon demo.

## Judging period: replay of recorded data

Live CoinMarketCap Startup-tier access ends at submission close (09 Dec 2026 23:59 UTC). To keep the app working during judging, real responses are recorded beforehand and shipped with the app.

What is recorded:

- One file per CoinMarketCap request in `data/snapshots/cmc/`.
- One Finnhub quote per underlying asset in `data/snapshots/finnhub/`.
- The current set was captured on 04 Dec 2026 at 14:15 UTC. The requests run one after another, so the set spans a few seconds. This is the final set used during judging.

How replay works:

- When any CoinMarketCap response comes from a recorded snapshot, the app switches to replay. All CoinMarketCap calls are then served from the recorded set, and Finnhub quotes come from the recorded files.
- The market session and the risk signals are evaluated as of the latest recorded response in the set, not the current time. The set is captured over a few seconds, one request after another. Premiums and signals therefore describe the moment the capture finished instead of a page of stale-data warnings.
- The API response carries `replay` (with `capturedAt`), `evaluatedAt` and `evaluatedSession`. `session` and `generatedAt` keep describing the live moment, so the clock in the top bar stays live.

How the UI labels it:

- A badge in the top bar reads `REPLAY · captured 04 Dec 14:15 UTC` (the date and time of the capture in use).
- A banner names the capture time and says the responses are recorded.
- The headline starts with `Replay as of ...`, and the telemetry footer shows SNAPSHOT instead of LIVE.

`CMC_DATA_MODE` controls where CoinMarketCap data comes from:

- `auto` (default): call CoinMarketCap live, and use the recorded snapshot when the plan is restricted or no key is set.
- `live`: call CoinMarketCap live only.
- `snapshot`: read recorded snapshots only, with no network call to CoinMarketCap.

### Recording snapshots

1. Put `CMC_API_KEY` and `FINNHUB_API_KEY` in the `.env` file inside your secrets folder.
2. Run `AFTERBELL_ENV_DIR=/path/to/secrets-folder node scripts/capture-snapshots.ts` from the repository root.
3. The script writes one file per CoinMarketCap request and one Finnhub quote per underlying asset. A CoinMarketCap file is written only for HTTP 200 with error code 0. A Finnhub file is written only for HTTP 200 with a numeric `c` and `t` above 0. Keys are redacted from the bodies. An existing file is kept when a call fails. Without `FINNHUB_API_KEY` the Finnhub part is skipped. The script exits with code 2 when not every call was captured.
4. Commit the files. `next.config.ts` includes `data/snapshots` in the bundle of the API routes.

## Risk method

Thresholds are defaults in `src/core/risk/thresholds.ts`. They are initial choices for this product, not universal financial rules.

| Check | Warning | Critical |
| --- | --- | --- |
| Premium or discount vs reference (absolute) | 1% or more | 3% or more |
| Top pool liquidity | below $250K | below $50K |
| 24h volume across all pools | below $10K | none |
| On-chain price stale | older than 5 min | none |
| Live reference stale (regular session) | older than 2 min | none |

Rules as implemented in `src/core/risk/riskEngine.ts`:

- Premium is `(on-chain / reference - 1) * 100`. A positive value is a PREMIUM, a negative value is a DISCOUNT.
- During the regular session the reference must be a live price no older than 2 minutes. Otherwise the signal STALE_REFERENCE is raised and no premium is computed.
- In every other phase the reference must be the last official close. Its timestamp must not be in the future and must not be older than the latest regular close (5 minutes of tolerance). Otherwise STALE_REFERENCE is raised and no premium is computed.
- A tokenized aggregate price, an unavailable price or a price that is not above zero is never a reference. The signal NO_REFERENCE (info) is raised and no premium is computed.
- When the session is unknown (a date outside the calendar), no reference policy applies and no premium is computed.
- The on-chain price needs a value above zero. If it is missing, the signal INSUFFICIENT_DATA is raised as critical. If it is older than 5 minutes, STALE_ONCHAIN_DATA is raised and no premium is computed.
- Top pool liquidity is taken from the pool with the largest known liquidity. A pool whose liquidity is unknown is skipped. If no pool has liquidity, INSUFFICIENT_DATA is raised as a warning.
- 24h volume is summed over all pools and checked separately from liquidity (LOW_ACTIVITY).
- State: INSUFFICIENT_DATA when the on-chain price is missing, or when there is neither a premium nor a pool with liquidity. Otherwise ALERT when any signal is critical, WATCH when any signal is a warning, and NORMAL when neither applies. Info signals do not change the state.
- Signals are sorted critical first.

AfterBell never does the following:

- It gives no buy or sell advice.
- It shows no execution price. The liquidity check is a share of pool liquidity, not a quote.
- It never shows a stale close as live. The reference is labeled Live or Last Close with its time, and a close that is not the latest one is rejected.
- It never uses a tokenized aggregate as the TradFi reference.

## Architecture

```
src/core        Provider-free logic: NYSE calendar, session phases, risk engine, thresholds, models. No imports from providers, next or react.
src/providers   Upstream adapters: CoinMarketCap client and mappers, Finnhub reference price, recorded snapshot store.
src/registry    The monitored assets and token mints (assets.json).
src/server      Orchestration: CMC request list, asset reports with telemetry, in-memory TTL cache, runtime wiring.
src/lib         Server environment reading and UI formatting and parsing helpers.
src/app/api     Route handlers: health, market-session, assets, assets/[id]/report.
src/components  Dashboard UI: command bar, radar table, detail panel, telemetry footer.
scripts         capture-snapshots.ts records real API responses.
data/snapshots  Recorded CoinMarketCap and Finnhub responses used for replay.
```

## Run locally

Requires Node 22.12 or newer.

1. Run `npm ci`.
2. Copy `.env.example` to a secrets folder outside this repository and name the copy `.env`. Fill in the keys there.
3. Set `AFTERBELL_ENV_DIR` in your shell to that folder. The folder must contain a file named `.env`.
4. Run `npm run dev`.

API keys never go inside the repository folder.

Environment variables (see `.env.example`):

| Variable | Purpose |
| --- | --- |
| `AFTERBELL_ENV_DIR` | Path to the external secrets folder. Local development only. Leave unset on hosting platforms and CI. |
| `CMC_API_KEY` | CoinMarketCap API key. |
| `FINNHUB_API_KEY` | Finnhub API key, used for reference prices. |
| `CMC_DATA_MODE` | `auto` (default), `live` or `snapshot`. |
| `JUPITER_API_KEY` | Not needed. The code reads it into the server environment and `/api/health` reports it as set or missing, but no provider uses it at runtime. |

Without a CoinMarketCap key and with `CMC_DATA_MODE=auto`, the CoinMarketCap client reads the recorded snapshots, so the app starts in replay mode from the committed files.

## API

- `GET /api/market-session` returns the current NYSE session state.
- `GET /api/assets` returns a risk report for every registry listing, with per-endpoint telemetry.
- `GET /api/assets/[id]/report` returns the report for one listing id (for example `NVDAx`), or 404 with `{ "error": "unknown asset" }`.
- `GET /api/health` returns `ok`, the time, and whether each key is set or missing (never the key).

All responses are sent with `Cache-Control: no-store`. Upstream calls go through a small in-memory TTL cache (60 s for CoinMarketCap, 30 s for Finnhub).

## Tests

- `npm test` runs `vitest run`.
- `npm run typecheck` runs `tsc --noEmit`.

## Data sources and disclaimer

- CoinMarketCap API: RWA quotes and DEX pools.
- Finnhub: reference prices. The free tier is for non-commercial use, and this project is a hackathon demo.

AfterBell is not financial advice. Signals are monitoring aids, and thresholds are initial choices that you should tune for your own use.
