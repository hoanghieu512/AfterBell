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
