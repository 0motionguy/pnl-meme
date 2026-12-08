<p align="center">
  <img src="assets/pnl-badge.png" alt="PNL" width="120" />
</p>

<h1 align="center">PNL: trade the traders</h1>

<p align="center">
  <b>See who is winning on Solana, what they bought, and copy it in one tap, with every number marked to the market by CoinGecko.</b><br />
  This repository opens a working slice of <a href="https://pnl.meme">pnl.meme</a>: the traders board, the copy ticket, the coin page and the market engine under them.
</p>

<p align="center"><b>Long Tail entry · Track: Trading &amp; Financial Markets</b></p>

<p align="center">
  <a href="https://pnl.meme">pnl.meme</a> ·
  <a href="#try-it-in-two-minutes">Try it</a> ·
  <a href="#how-the-numbers-are-made">The numbers</a> ·
  <a href="#how-coingecko-is-used">CoinGecko</a> ·
  <a href="#how-solana-is-used">Solana</a> ·
  <a href="#market-core">Market core</a> ·
  <a href="https://github.com/0motionguy/pnl-predict">PNL Predict</a>
</p>

<p align="center">
  <img src="docs/media/traders-copy.png" alt="The traders board above the coin page: tvmx's JOB buy picked, the entry drawn on the CoinGecko chart, the ticket copying it" width="900" />
</p>

---

## Who it is for

A memecoin trader on Solana finds the next trade by watching other traders: a wallet high on a leaderboard, a call in a
group chat. What reaches them is a screenshot of someone's profit. The coin is on another site, the chart on a third,
the buy in a wallet app, and nothing says where the trader got in compared with the price now.

PNL puts those on one screen: the trader, their buy, where it sits on the coin's chart, what it made since, and a ticket
that copies it at the size you choose.

## Try it in two minutes

```sh
npm install
cp .env.example .env     # put your CoinGecko key in it; a free Demo key works
npm run coin-page        # open http://127.0.0.1:4400
```

No wallet is needed. The page quotes and never signs: it holds no keys and builds no transactions.

## What you can do

1. **See who is winning.** Four real buys from PNL's leaderboards (#3 on the Pump board; #4, #7 and #23 on the FOMO board), each marked to now by
   CoinGecko: the coin and the size, the market cap at the buy and now, and the result in percent and in dollars if the
   trader still holds. The board ranks them by that result and refreshes every 30 seconds.
2. **Copy one.** Pick a trader. The page opens the coin and draws their entry on the CoinGecko chart: a line at their
   price, and a mark at the moment of the buy when its time is known (the chart switches to four-hour candles so a buy
   from last week is on it). The ticket turns into a copy of that buy: pick 0.1, 0.5, 1 or 5 SOL and it shows what you
   get, the price you pay against theirs, your size as a share of theirs, the price impact and the route.
3. **Trade any coin.** Paste a Solana mint address. BUY or SELL at the same four sizes, each quoted live.
4. **Call it on PNL Predict.** The board's two leaders, head to head: who makes more PnL in the next 24 hours. The card links
   to [PNL Predict](https://pnl.meme/predict), where traders are called in markets like this one (Solana Devnet, test dollars, its own repository:
   [pnl-predict](https://github.com/0motionguy/pnl-predict)).

**COPY ON PNL** (or **TRADE ON PNL**) opens the coin on pnl.meme, where the same ticket signs with the trader's own wallet.

<p align="center">
  <img src="docs/media/coin-page-sell.png" alt="The ticket quoting a 0.5 SOL sale of STONK" width="300" />
  &nbsp;
  <img src="docs/media/coin-page-phone.png" alt="The traders board and coin page on a phone" width="260" />
  &nbsp;
  <img src="docs/media/predict.png" alt="PNL Predict: markets on traders" width="300" />
</p>

## How the numbers are made

| Figure | How |
| --- | --- |
| A trader's result | CoinGecko's market cap now over the market cap at their buy, minus one. In dollars: their size times that. |
| Their entry price | CoinGecko's price now times the cap at the buy over the cap now. A coin's supply is its cap over its price, so a cap names a price. |
| The cap at the buy | Stored with each trade in [`trades.json`](apps/coin-page/trades.json), in CoinGecko's own terms, so then and now are measured the same way. |
| What a size gets | Jupiter's route quote for that exact amount, with 1% slippage. A sale is sized at CoinGecko's price: SELL 0.5 sells what 0.5 SOL of the coin is worth. |
| Token amounts | Each mint's decimals, read from Solana (`getTokenSupply`). |

Worked through with JOB on 8 December: tvmx bought $5.6K at a $3.14M cap. With CoinGecko at a $3.63M cap and $0.003721,
the result is 3.63 / 3.14 − 1 = +15.6%, about +$875, and the entry price is $0.003721 × 3.14 / 3.63 = $0.003219, which
is where the chart draws the line.

## Built for Long Tail (1 to 15 December 2026)

PNL, its trader data, its rankings and its trade ticket existed before the hackathon. Everything in this repository was
written during it. The **market core** was developed from 6 December inside the PNL app's private repository, serves
pnl.meme since its 7 December release, and is published here as a standalone package, without that history, on
8 December. The **traders board, the copy ticket and the coin page** were built on it for this repository on
8 December.

| New since 1 December | Where |
| --- | --- |
| The traders board: four leaderboard buys marked to now by CoinGecko, ranked live | [`apps/coin-page/server.ts`](apps/coin-page/server.ts) (`traders`) |
| The copy ticket: a trader's entry on the chart, your size against theirs, live route quotes | [`apps/coin-page/page.html`](apps/coin-page/page.html) |
| The coin page: CoinGecko market and candles beside the ticket, BUY and SELL for any mint | [`apps/coin-page/`](apps/coin-page) |
| One engine for every market read: quotes and candles, per chain, through a router | [`packages/market-core/src/index.ts`](packages/market-core/src/index.ts), [`router.ts`](packages/market-core/src/router.ts) |
| The CoinGecko source: batch quotes, token candles, the top-pool fallback, plan-aware batching | [`coingecko.ts`](packages/market-core/src/coingecko.ts) |
| Spend control: a per-minute budget, a cooldown after a 429, key rotation | [`limits.ts`](packages/market-core/src/limits.ts) |
| Candle refresh, and minute bars folded into five-minute bars | [`refresh.ts`](packages/market-core/src/refresh.ts), [`candles-fold.ts`](packages/market-core/src/candles-fold.ts) |

## How CoinGecko is used

CoinGecko's on-chain API is the source of every market figure on the page.

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | The board: all four coins in one request (cap, price, image), and each coin page's price, market cap (FDV when the cap is not reported), liquidity, 24 h volume and change, and SOL's price for the dollar figures. |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}` | The chart's candles, hourly or four-hourly, on plans that serve token OHLCV. |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` and `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?token={address}` | The same candles from the coin's top pool, for Demo keys. The pool is remembered for an hour, so candles after a quote cost one request. |

Demo keys use `api.coingecko.com` with `x-cg-demo-api-key`; Pro and Analyst keys use `pro-api.coingecko.com` with
`x-cg-pro-api-key`. The key stays on the server: the browser only talks to the page's own two routes.

## How Solana is used

Every coin is a Solana mint address, validated as base58 (32 to 44 characters) before any request is made, and its
market is read from its Solana pools through CoinGecko's `solana` network. The page reads each mint's decimals from
Solana itself (`getTokenSupply`, on any RPC you set in `SOLANA_RPC_URL`) and quotes every size across Solana's pools
through Jupiter. On pnl.meme the same ticket sends the swap, signed by the trader's own Solana wallet.

## Market core

The engine under the page, usable on its own:

```ts
import { createMarketCore } from "@pnl/market-core";

const core = createMarketCore({ coingecko: { apiKey: process.env.COINGECKO_API_KEY, plan: "demo" } });

const quotes = await core.quote("sol", ["9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump"]);
const bars = await core.candles({ chain: "sol", address: "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump" }, "1h", { limit: 12 });
```

- **One contract for absence.** A quote map leaves an unknown coin out and prices a dead one at nothing, so a screen can
  tell "never seen" from "no market" and never shows a stale price as current.
- **Ordered sources per capability.** CoinGecko can lead (candles) or fill only what an earlier source left empty
  (quotes). Plug in any `MarketSource` of your own; the router fails over and merges.
- **Never throws for an upstream's reason.** Timeouts, 429s and malformed answers become absent data and a cooldown.
  Responses are size-capped and keys are scrubbed from every error message.
- **A switch you can flip live, and spend you can predict.** The config may be read on every call; a per-minute budget
  stays under the plan's published limit, round-robin over several keys.

```mermaid
flowchart LR
  B[traders board] --> Q[core.quote]
  P[coin page<br/>chart] --> C[core.candles]
  P --> Q
  T[ticket] --> J[Jupiter<br/>route quote]
  T --> S[Solana RPC<br/>decimals]
  Q --> R{router}
  C --> R
  R --> G[CoinGecko<br/>on-chain API]
  G --> L[limits<br/>budget, 429 cooldown, keys]
```

## Run it

Needs Node 22.18 or newer (it runs TypeScript directly) and a CoinGecko API key.

```sh
npm install
cp .env.example .env
npm test                                     # 79 tests, offline
npm run typecheck
npm run coin-page                            # the page, port 4400
node --env-file=.env examples/quote-and-candles.ts [mint]   # the core in a terminal
```

Real output of the example (Pro key, 8 December 2026):

```
JOB (DogWifJob)  9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump
  price      $0.00380029   24h -12.12%   1h +1.88%   5m -0.04%
  market cap $3,701,870.11   liquidity $115,063.3   24h volume $1,092,061.37
  24h trades 11061 buys / 10420 sells
```

The tests cover the router's ordering and merging, the CoinGecko parsers (a 120-digit figure included), the pool
fallback, budgets and cooldowns, key redaction and the candle refresh, against recorded response shapes.

## What is open and what is not

Open here: the market engine, the coin page, the copy ticket, and the traders board with four published trades.

Not in this repository: how PNL finds and ranks traders, its trader data beyond these four trades, the trade and exit
execution, the copy trading engine, our other market sources and our internal APIs. They run at
[pnl.meme](https://pnl.meme).

## License

Code: [MIT](LICENSE). The PNL name and logo, the traders' pictures, the coin images and the screenshots are not covered
by the license.

Market data [powered by CoinGecko](https://www.coingecko.com/en/api).
