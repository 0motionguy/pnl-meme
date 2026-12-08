<p align="center">
  <img src="assets/pnl-badge.png" alt="PNL" width="120" />
</p>

<h1 align="center">PNL: trade the traders</h1>

<p align="center">
  <b>The social trading app on Solana. See who is winning, what they hold right now, and trade it in one tap.</b><br />
  This repository opens PNL's coin page, the trading view with CoinGecko's market beside the ticket, and the market
  engine under it.
</p>

<p align="center">
  <a href="https://pnl.meme">pnl.meme</a> ·
  <a href="#the-coin-page">Coin page</a> ·
  <a href="#market-core">Market core</a> ·
  <a href="#how-coingecko-is-used">CoinGecko</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="https://github.com/0motionguy/pnl-predict">PNL Predict</a>
</p>

---

## The coin page

<p align="center">
  <img src="docs/media/coin-page.png" alt="The PNL coin page: JOB's CoinGecko market and hourly candles beside the trade ticket" width="900" />
</p>

The view a trader opens before they buy: a Solana coin's market from CoinGecko next to PNL's trade ticket, which says
what the size you pick does right now.

```sh
npm install
COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo npm run coin-page    # then open http://127.0.0.1:4400
```

- **The market, from CoinGecko.** Price, 24 h change, market cap, liquidity and 24 h volume, and the last 72 hourly
  candles, all read through the [market core](#market-core). Hover a candle for its open, high, low, close and volume.
  The figures refresh every 30 seconds.
- **The ticket.** PNL's four sizes (0.1, 0.5, 1 and 5 SOL), BUY or SELL. Each choice asks Jupiter for a live route
  and shows what arrives: the tokens a buy gets, the SOL a sale returns, the price per token, the price impact and the
  venues. A sale is sized at CoinGecko's price, so SELL 0.5 sells what 0.5 SOL of the coin is worth.
- **Any coin.** Paste a mint address, or pick one of the four coins on PNL's trade cases.
- **TRADE ON PNL** opens the same coin on pnl.meme, where the ticket signs with the trader's own wallet. This page
  quotes and never signs: it holds no keys and builds no transactions.

<p align="center">
  <img src="docs/media/coin-page-sell.png" alt="The ticket quoting a 0.5 SOL sale of STONK" width="300" />
  &nbsp;
  <img src="docs/media/coin-page-phone.png" alt="The coin page on a phone" width="220" />
</p>

The server is one file, [`apps/coin-page/server.ts`](apps/coin-page/server.ts): two read-only routes (`/api/coin/{mint}`
and `/api/ticket/{mint}`), mint addresses validated before any request, sizes limited to the ticket's four. The page,
[`page.html`](apps/coin-page/page.html), draws the chart on a canvas with no chart library.

## PNL in one minute

Other terminals show you the coin. PNL shows you the trader.

| | |
| --- | --- |
| **Trade** | Every coin page has a ticket: pick 0.1, 0.5, 1 or 5 SOL, BUY or SELL, and an optional 2x exit that takes your stake back when the coin doubles. The swap is routed by Jupiter and signed by your own Solana wallet. |
| **Traders** | A leaderboard of realised profit across the venues memecoin traders use, live pages that show what a trader is in right now, and a share card for every trade. |
| **Predict** | Markets on traders, not only on prices: who earns more in 24 hours, who beats BTC or SOL, who gets liquidated. Running on Solana Devnet with test dollars ([pnl-predict](https://github.com/0motionguy/pnl-predict)). |
| **Copy trading** | Copy a trader's moves with your own wallet, within the limits you set. |

<p align="center">
  <img src="docs/media/trade-ticket.png" alt="The trade ticket on a coin page" width="420" />
  &nbsp;
  <img src="docs/media/case-stonk.png" alt="A trader's STONK buy as a PNL case" width="260" />
</p>

<p align="center">
  <img src="docs/media/predict.png" alt="PNL Predict: markets on traders" width="860" />
</p>

## Built for Long Tail (1 to 15 December 2026)

PNL, its trader data, the trade ticket and the trader pages existed before the hackathon. Everything in this repository
was written during it. The **market core** was developed from 6 December inside the PNL app's private repository,
serves pnl.meme since its 7 December release, and is published here as a standalone package, without that history, on
8 December. It puts every quote and every candle in the app behind one engine, with **CoinGecko's on-chain API as the
source of record**. The **coin page** was built on it for this repository on 8 December.

| New since 1 December | Where |
| --- | --- |
| The coin page: CoinGecko market and candles beside the ticket, with live route quotes for every size | [`apps/coin-page/`](apps/coin-page) |
| One engine for every market read: quotes and candles, per chain, through a router | [`packages/market-core/src/index.ts`](packages/market-core/src/index.ts), [`router.ts`](packages/market-core/src/router.ts) |
| The CoinGecko source: batch quotes, token candles, the top-pool fallback, plan-aware batching | [`coingecko.ts`](packages/market-core/src/coingecko.ts) |
| A live switch per capability (primary, fill, off), read on every call | [`config.ts`](packages/market-core/src/config.ts) |
| Spend control: a per-minute budget, a cooldown after a 429, key rotation | [`limits.ts`](packages/market-core/src/limits.ts) |
| Candle refresh: which coins to update, how often, and when to rest one that has no market | [`refresh.ts`](packages/market-core/src/refresh.ts) |
| Minute bars folded into five-minute bars, so one request writes both | [`candles-fold.ts`](packages/market-core/src/candles-fold.ts) |

## Market core

```ts
import { createMarketCore } from "@pnl/market-core";

const core = createMarketCore({ coingecko: { apiKey: process.env.COINGECKO_API_KEY, plan: "demo" } });

const quotes = await core.quote("sol", ["9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump"]);
const bars = await core.candles({ chain: "sol", address: "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump" }, "1h", { limit: 12 });
```

What it does for a trading app:

- **One contract for absence.** A quote map leaves an unknown coin out and prices a dead one at nothing. A screen can tell
  "we have never seen this coin" from "this coin has no market", and never shows a stale price as current.
- **Ordered sources per capability.** CoinGecko can lead (candles) or fill only what an earlier source left empty
  (quotes). Plug in any `MarketSource` of your own; the router fails over and merges.
- **Never throws for an upstream's reason.** Timeouts, 429s and malformed answers become absent data and a cooldown, not
  a broken page. Responses are size-capped and keys are scrubbed from every error message.
- **A kill switch you can flip live.** The config may be a function read on every call: turn CoinGecko off for quotes
  and keep it for candles without a deploy.
- **Spend you can predict.** A per-minute budget under the plan's published limit, round-robin over several keys, and a
  rest for a coin no source knows, so it cannot hold the head of every refresh.

```mermaid
flowchart LR
  A[coin page<br/>chart, ticket] --> Q[core.quote]
  A --> C[core.candles]
  Q --> R{router}
  C --> R
  R -->|primary or fill| G[CoinGecko<br/>on-chain API]
  R -->|optional| S[your MarketSource]
  G --> L[limits<br/>budget, 429 cooldown, keys]
```

## How CoinGecko is used

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/{network}/tokens/multi/{addresses}?include=top_pools` | Batch quotes: price, market cap (FDV when the cap is not reported), liquidity, volume, price change, buys and sells. Up to 50 addresses a request on Pro, 30 on Demo. |
| `GET /onchain/networks/{network}/tokens/{address}?include=top_pools` | One coin's quote, and its top pool for candles. |
| `GET /onchain/networks/{network}/tokens/{address}/ohlcv/{timeframe}` | A coin's candles (minute, hour, day, with aggregation) on plans that serve token OHLCV. |
| `GET /onchain/networks/{network}/pools/{pool}/ohlcv/{timeframe}?token={address}` | The same candles from the coin's top pool, for Demo keys and plans without token OHLCV. The pool is remembered for an hour, so candles after a quote cost one request. |

Demo keys use `api.coingecko.com` with `x-cg-demo-api-key`; Pro and Analyst keys use `pro-api.coingecko.com` with
`x-cg-pro-api-key`.

## How Solana is used

Solana is the first chain of the core. A coin is its **mint address**, validated as base58 (32 to 44 characters) before
any request is made; its market is read from its Solana pools through CoinGecko's `solana` network. In the app, the
quote and candles from the core drive the coin page's chart and figures, and the trade ticket beside them swaps through
Jupiter, signed by the trader's own Solana wallet. The coin page in this repository does the same up to the signature:
it reads each mint's decimals from Solana itself (`getTokenSupply`, on any RPC you set in `SOLANA_RPC_URL`) and quotes
every size across Solana's pools through Jupiter. Base, BNB Chain and Ethereum are supported by the core's same code.

## Run it

Needs Node 22.18 or newer (it runs the TypeScript example directly) and a CoinGecko API key (a free Demo key works).

```sh
npm install
npm test
COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo npm run coin-page                       # the coin page, port 4400
COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo node examples/quote-and-candles.ts [mint]  # the core in a terminal
```

Real output (Pro key, 8 December 2026):

```
JOB (DogWifJob)  9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump
  price      $0.00380029   24h -12.12%   1h +1.88%   5m -0.04%
  market cap $3,701,870.11   liquidity $115,063.3   24h volume $1,092,061.37
  24h trades 11061 buys / 10420 sells

Last 12 one-hour candles (fresh):
hour (UTC)               open         high          low        close      volume
----------------  -----------  -----------  -----------  -----------  ----------
2026-12-07 17:00  $0.00442816  $0.00464557  $0.00436859  $0.00451988  $31,789.36
2026-12-07 18:00  $0.00451988  $0.00463971  $0.00426290  $0.00430061  $14,322.29
...
2026-12-08 04:00  $0.00375854  $0.00387835  $0.00370278  $0.00382925  $22,878.41
```

79 tests cover the router's ordering and merging, the CoinGecko parsers, the pool fallback, budgets and cooldowns, key
redaction, and the candle refresh. They run offline against recorded response shapes.

## What is open and what is not

Open here: the market engine, complete and usable on its own with a CoinGecko key, and the coin page built on it.

Not in this repository: PNL's trader data and how it is gathered, the rankings, the trade and exit execution, the copy
trading engine, our other market sources and our internal APIs. The trader pages and Predict are shown above as
screenshots of the live app at [pnl.meme](https://pnl.meme).

## License

Code: [MIT](LICENSE). The PNL name and logo and the screenshots are not covered by the license.

Market data [powered by CoinGecko](https://www.coingecko.com/en/api).
