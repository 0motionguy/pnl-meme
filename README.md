<p align="center">
  <img src="docs/media/banner.png" alt="PNL: trade the traders. The live coin window with CoinGecko's candles and PNL's read line, and the copy ticket with its risk line" width="100%" />
</p>

<h1 align="center">PNL: trade the traders</h1>

<p align="center">
  <b>See what Solana's ranked traders hold right now, what it did since, and copy it with the risk of your size in front of you.</b><br />
  Every market figure from CoinGecko. This repository opens a working slice of <a href="https://pnl.meme">pnl.meme</a>: the traders board, the copy ticket with its risk line, the coin page, a live PNL Predict market and the market engine under them.
</p>

<p align="center"><b>Long Tail entry · Track: Trading &amp; Financial Markets</b></p>

<p align="center">
  <b><a href="https://trade.pnl.social">Live demo: trade.pnl.social</a></b> ·
  <a href="#try-it-in-two-minutes">Try it</a> ·
  <a href="#how-the-numbers-are-made">The numbers</a> ·
  <a href="#the-risk-line">Risk</a> ·
  <a href="#how-coingecko-is-used">CoinGecko</a> ·
  <a href="#how-solana-is-used">Solana</a> ·
  <a href="#market-core">Market core</a>
</p>

<p align="center">
  <img src="docs/media/traders-copy.png" alt="The traders board with tibbiracer's ETCHY position picked: the coin's market and holder figures from CoinGecko, the chart drawn where PNL read it, and the ticket copying it at 1 SOL with its risk lines" width="900" />
  <br /><sub>The live demo, 10 December 10:04 UTC: tibbiracer (#8) holds $128.9K of ETCHY, +21.20% since PNL's read. The chart marks where PNL read the position; the ticket copies it at 1 SOL: under 0.01% price impact, 0.04% of the coin's $140.6K liquidity.</sub>
</p>

---

## Who it is for

A memecoin trader on Solana finds the next trade by watching other traders: a wallet high on a leaderboard, a call in a
group chat. What reaches them is a screenshot of someone's profit. The coin is on another site, the chart on a third,
the buy in a wallet app, and nothing tells them what their own size would do to a thin pool.

PNL puts those on one screen: the trader, what they hold, how it moved since, where that sits on the coin's chart, and a
ticket that copies it at your size and shows the risk of that size before you press.

**Two entries, two products.** Our other entry, [PNL Social](https://github.com/0motionguy/pnl-social) (Analytics, Data
& Media), turns one finished trade into a live case to share. This one is the trading desk: open positions, copied, with
the risk read out.

## Try it in two minutes

```sh
npm install
cp .env.example .env     # put your CoinGecko key in it; a free Demo key works
npm run coin-page        # open http://127.0.0.1:4400
```

Or open the live demo at [trade.pnl.social](https://trade.pnl.social). No wallet is needed: the page quotes and never
signs. It holds no keys and builds no transactions.

## What you can do

1. **See who is winning.** Six open positions held by ranked PNL traders (#2, #3, #8, #11, #22 and #25 on the FOMO
   board), as PNL read them on 8 December at 19:19 UTC: the coin, the amount, its dollar value at the read. Each is
   marked to now by CoinGecko: what it holds now, the move since the read in percent and in dollars, if still held.
2. **Copy one.** Pick a trader. The page opens the coin with CoinGecko's chart and draws the price at PNL's read on it,
   with a mark at the read's time. The ticket turns into a copy: pick 0.1, 0.5, 1 or 5 SOL and it shows what you get,
   your price against the price at the read, your size as a share of theirs and the route.
3. **See the risk of your size.** Under every quote: the price impact, your size against the coin's liquidity (its top
   pool's reserve), the pool against the market cap, the coin's 24 h move and the age of the read. Past 2% impact the ticket says so in red. See
   [The risk line](#the-risk-line).
4. **Trade any coin.** Paste a Solana mint address. BUY or SELL at the same four sizes, each quoted live.
5. **Call it on PNL Predict.** The board carries a live trader head-to-head from [PNL Predict](https://pnl.meme/predict):
   its real question, the two traders, the time picks close, and a link to that market. It is the open market that
   closes soonest, read from PNL Predict's public feed every five minutes. PNL Predict runs on Solana Devnet with test
   dollars, so the card says "test market"; its code is public too:
   [pnl-predict](https://github.com/0motionguy/pnl-predict).

**COPY ON PNL** (or **TRADE ON PNL**) opens the coin on pnl.meme, where the same ticket signs with your own Solana wallet.

<p align="center">
  <img src="docs/media/coin-page-sell.png" alt="The ticket quoting a 0.5 SOL sale of ETCHY, with its risk block" width="280" />
  &nbsp;
  <img src="docs/media/coin-page-phone.png" alt="The traders board and coin page on a phone" width="250" />
  &nbsp;
  <img src="docs/media/predict.png" alt="The PNL Predict card: who earns more on Hyperliquid, eztic (Pump.fun #1) or grifterthegoat (FOMO #1), picks close 11 Dec 03:00 UTC" width="300" />
</p>

## How the numbers are made

| Figure | How |
| --- | --- |
| A position at PNL's read | From PNL's public traders feed (`pnl.meme/api/network/traders`): the trader, their rank, the mint, the token amount, its dollar value and the read time. Stored in [`positions.json`](apps/coin-page/positions.json) by `npm run positions`. |
| The price at the read | CoinGecko's 5-minute candle that closes at the read, fetched by the same script. For all six positions, PNL's dollar value over its token amount matched that close within about 1%. |
| What it holds now | The token amount times CoinGecko's price now. |
| The move since the read | CoinGecko's price now over the price at the read, minus one. In dollars: what it holds now minus its value at the read. |
| What a size gets | Jupiter's route quote for that exact amount, with 1% slippage. A sale is sized at CoinGecko's price: SELL 0.5 sells what 0.5 SOL of the coin is worth. |
| Token amounts | Each mint's decimals, read from Solana (`getTokenSupply`); when the RPC refuses, from Jupiter's token list. |

A read is a snapshot of a position that was open at that moment, not the trader's buy. So the board says "since PNL's
read, if still held" and never shows an entry price it does not have.

Worked through with ETCHY on 9 December: PNL read tibbiracer holding 31,432,771 ETCHY worth $107,354, at CoinGecko's
$0.0033822. With CoinGecko at $0.0037119, the position holds 31,432,771 × 0.0037119 = $116,675, a move of
0.0037119 / 0.0033822 − 1 = +9.75%, +$10,362 since the read. The chart's yellow line sits at $0.0033822.

## The risk line

Every quote carries a risk block, built from figures the page already read (no extra request):

| Line | What it tells you | Source |
| --- | --- | --- |
| Price impact | How far this size moves the price: its route rate against the rate of a trade a twentieth of its size, quoted together. Above 2%, the ticket warns: "This size moves the price more than 2% against you. A smaller size fills closer to the market." | Two Jupiter quotes |
| Your size vs liquidity | Your size in dollars as a share of the coin's liquidity | CoinGecko (the top pool's reserve, the figure GeckoTerminal shows; the token's own total only when no pool is listed) |
| Pool vs market cap | How deep the market is for the coin's size; a few percent means a thin book under a large cap | CoinGecko |
| 24 h move | How fast the coin is moving under you | CoinGecko |
| Read | The age of the quote, so a stale figure is visible | the page |

When CoinGecko does not report a figure, its line says so instead of guessing. The rules live in
[`risk.ts`](apps/coin-page/risk.ts) with their tests.

## Built for Long Tail (1 to 15 December 2026)

PNL, its trader data, its rankings and its trade ticket existed before the hackathon. Everything in this repository was
written during it. The **market core** was developed from 6 December inside the PNL app's private repository, serves
pnl.meme since its 7 December release, and is published here as a standalone package, without that history, on
8 December. The **traders board, the copy ticket, the risk line, the Predict card and the coin page** were built on it
for this repository from 8 December.

| New since 1 December | Where |
| --- | --- |
| The positions builder: the public feed read, CoinGecko's price at each read, the six positions written down | [`build-trades.ts`](apps/coin-page/build-trades.ts), [`positions.ts`](apps/coin-page/positions.ts) |
| The traders board, marked to now by CoinGecko; the routes behind the page | [`app.ts`](apps/coin-page/app.ts) |
| The risk line on every quote | [`risk.ts`](apps/coin-page/risk.ts) |
| The live PNL Predict head-to-head | [`predict.ts`](apps/coin-page/predict.ts) |
| The page: board, chart with the read drawn on it, copy ticket, phone layout | [`public/index.html`](apps/coin-page/public/index.html) |
| The coin's facts row: the words and colours of its five figures, tested | [`public/facts-view.js`](apps/coin-page/public/facts-view.js) |
| The same app on Cloudflare Workers, live at [trade.pnl.social](https://trade.pnl.social) | [`worker.ts`](apps/coin-page/worker.ts), [`wrangler.jsonc`](apps/coin-page/wrangler.jsonc) |
| One engine for every market read: quotes and candles, per chain, through a router | [`packages/market-core/src/index.ts`](packages/market-core/src/index.ts), [`router.ts`](packages/market-core/src/router.ts) |
| The CoinGecko source: batch quotes, token candles, the top-pool fallback, plan-aware batching | [`coingecko.ts`](packages/market-core/src/coingecko.ts) |
| Spend control: a per-minute budget, a cooldown after a 429, key rotation | [`limits.ts`](packages/market-core/src/limits.ts) |
| Candle refresh, and minute bars folded into five-minute bars | [`refresh.ts`](packages/market-core/src/refresh.ts), [`candles-fold.ts`](packages/market-core/src/candles-fold.ts) |

## How CoinGecko is used

CoinGecko's on-chain API is the source of every market figure on the page. Market data is credited where it is shown:
the header, the board's note and the page foot name CoinGecko (the note and the foot link to it), and the ticket says
which of its figures are CoinGecko's.

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | The board: all six coins in one request (price, cap, image). Each coin page's price, market cap (FDV when the cap is not reported), liquidity (the top pool's reserve), 24 h volume and change, and SOL's price for the dollar figures. The risk line reads its pool and 24 h figures from the same answer. |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}` | The chart's candles, hourly or four-hourly, on plans that serve token OHLCV. At build time, the 5-minute candle at each read (`ohlcv/minute?aggregate=5&before_timestamp=…`). |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` and `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?token={address}` | The same candles from the coin's top pool, for Demo keys. The pool is remembered for an hour, so candles after a quote cost one request. |
| `GET /onchain/networks/solana/tokens/{address}/info` | The coin window's second row: HOLDERS, TOP 10 HOLD (share of the supply), GT SCORE (GeckoTerminal's 0 to 100 score) and MINT · FREEZE (renounced, or still held, in red). When CoinGecko reports neither authority but the coin has left its pump.fun curve, that tile reads GRADUATED with the days since, as on ETCHY: a fact the page can stand behind instead of a blank. A top-10 share over 40 % turns red too: on a memecoin that much in ten wallets can move the price on its own. |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=7` | The line under HOLDERS: how many holders the coin gained or lost in the last 7 days. |
| `GET /onchain/networks/solana/tokens/{address}/trades` | BUY $ SHARE: the share of the dollar volume that was buying over the coin's last 300 trades (anomalous trades left out), with the minutes those trades span. On a busy coin that is a few minutes; on a quiet one, hours. |

The last three are read together through `/api/facts/{mint}`, cached for a minute. The holders chart and the token's
trades are paid-plan reads (Analyst and up): with a Demo key the plan refuses them once, the source marks them for 24 h,
and their cells show a dash while the rest of the row still answers.

Demo keys use `api.coingecko.com` with `x-cg-demo-api-key`; Pro and Analyst keys use `pro-api.coingecko.com` with
`x-cg-pro-api-key`. The key stays on the server (a Worker secret in the live demo): the browser only talks to the page's
own routes.

## How Solana is used

Every coin is a Solana mint address, validated as base58 (32 to 44 characters) before any request is made, and its
market is read from its Solana pools through CoinGecko's `solana` network. The page reads each mint's decimals from
Solana itself (`getTokenSupply`, on any RPC you set in `SOLANA_RPC_URL`) and quotes every size across Solana's pools
through Jupiter. On pnl.meme the same ticket sends the swap, signed by the trader's own Solana wallet. The Predict card's
markets settle on Solana Devnet.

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
- **Never throws for an upstream's reason.** Timeouts, 429s, redirects and malformed answers become absent data and a
  cooldown. Responses are size-capped and keys are scrubbed from every error message.
- **Runs on Node and on Cloudflare Workers.** Only `fetch`, timers and zod; no Node-only module.
- **A switch you can flip live, and spend you can predict.** The config may be read on every call; a per-minute budget
  stays under the plan's published limit, round-robin over several keys.

```mermaid
flowchart LR
  F[PNL traders feed<br/>npm run positions] --> PJ[positions.json]
  PJ --> B[traders board]
  B --> Q[core.quote]
  P[coin page<br/>chart] --> C[core.candles]
  P --> Q
  T[ticket + risk line] --> J[Jupiter<br/>route quote]
  T --> S[Solana RPC<br/>decimals]
  PR[Predict card] --> PP[PNL Predict<br/>markets feed]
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
npm test                                     # 123 tests, offline
npm run typecheck
npm run coin-page                            # the page, port 4400
npm run positions                            # re-read the six positions from PNL's public feed (writes positions.json)
node --env-file=.env examples/quote-and-candles.ts [mint]   # the core in a terminal
```

Deploy the page to your own Cloudflare account (the Worker serves `public/` and the routes, the key is a secret):

```sh
cd apps/coin-page
npx wrangler@4 secret put COINGECKO_API_KEY
npx wrangler@4 deploy                         # add --var COINGECKO_PLAN:pro for a Pro or Analyst key
```

trade.pnl.social is this Worker, deployed from this branch with a paid key and `--var COINGECKO_PLAN:pro`: a paid key sent
to the Demo root is refused (CoinGecko error 10010), so the plan must match the key.

Real output of the example (Pro key, 8 December 2026):

```
JOB (DogWifJob)  9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump
  price      $0.00380029   24h -12.12%   1h +1.88%   5m -0.04%
  market cap $3,701,870.11   liquidity $115,063.3   24h volume $1,092,061.37
  24h trades 11061 buys / 10420 sells
```

The tests cover the router's ordering and merging, the CoinGecko parsers (a 120-digit figure included), the pool
fallback, budgets and cooldowns, key redaction, redirects, the candle refresh, and the page's own logic: picking the
positions, marking them, the risk rules, the coin facts row's words and colours, the Predict pick and every route,
against recorded response shapes.

## What is open and what is not

Open here: the market engine, the coin page, the copy ticket and its risk line, the Predict card, the board with six
positions read from PNL's public feed, and the script that reads them.

Not in this repository: how PNL finds and ranks traders, its trader data beyond the public feed, the trade and exit
execution, the copy trading engine, our other market sources and our internal APIs. They run at
[pnl.meme](https://pnl.meme).

## Team

Built by [@itsmiroko](https://x.com/itsmiroko), PNL's founder.

## License

Code: [MIT](LICENSE). The PNL name and logo, the traders' pictures, the coin images and the screenshots are not covered
by the license.

Market data [powered by CoinGecko](https://www.coingecko.com/en/api).
