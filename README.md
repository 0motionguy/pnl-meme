<p align="center">
  <img src="apps/coin-page/public/logo.png" alt="PNL" height="64" />
</p>

<h1 align="center">PNL.meme — Trade the Traders</h1>

<p align="center">
  <b>A cross-platform social trading companion for discovering, following and understanding memecoin and perpetual traders.</b>
</p>

<p align="center">
  <b>FULL APPLICATION</b> · <a href="https://pnl.meme">pnl.meme</a><br />
  <b>COINGECKO INTERACTIVE DEMO</b> · <a href="https://trade.pnl.social">trade.pnl.social</a><br />
  <b>SPOT LEADERBOARD</b> · <a href="https://pnl.meme/traders">pnl.meme/traders</a><br />
  <b>PERPS LEADERBOARD</b> · <a href="https://pnl.meme/traders?source=perps">pnl.meme/traders?source=perps</a>
</p>

<p align="center">Long Tail hackathon · Track: Trading &amp; Financial Markets · Market data <a href="https://www.coingecko.com/en/api">powered by CoinGecko</a></p>

---

Other terminals show the asset. PNL shows the trader. Trading is already a spectator sport: people follow a wallet up a
leaderboard, a caller's screenshot, a big perps bet going live. What they get today is scattered: the trader on one
site, the coin on another, the chart on a third, the buy in a wallet app. PNL puts the trader first: who is winning,
what they hold right now, how it moved, and what you can do about it: copy the buy, follow them, predict on them, or
look at their perps book.

<p align="center">
  <img src="docs/media/app-traders.png" alt="The PNL leaderboard on pnl.meme: the top three traders on a podium, Live now, and the top five card" width="900" />
  <br /><sub><b>Full application (pnl.meme), not in this repository.</b> Trader discovery: one leaderboard across FOMO, pump.fun, GMGN, KOL, Axiom and Polymarket, who is live now, and a shareable top five card. 15 December 2026.</sub>
</p>

<p align="center">
  <img src="docs/media/app-perps.png" alt="The PNL perps leaderboard: Hyperliquid accounts ranked by 7-day profit, by app, and the biggest live bets" width="900" />
  <br /><sub><b>Full application (pnl.meme), not in this repository.</b> The perps leaderboard: Hyperliquid accounts with a linked X, ranked by 7-day profit, filtered by the app they trade through, and the biggest live bets. 15 December 2026.</sub>
</p>

## What PNL is

**The platform (built before the hackathon, live at [pnl.meme](https://pnl.meme)):**

- **Trader discovery and identity.** Ranked boards for memecoin traders (FOMO, pump.fun, GMGN, KOL, Axiom, Solana
  wallets) and perpetual traders (Hyperliquid), each trader with a profile, an X identity and a passport.
- **Cross-platform performance.** One leaderboard ranks realised profit across FOMO, pump.fun, GMGN and Solana
  wallets; the perps board ranks Hyperliquid accounts by their own profit; both over 24 hours, 7 days and 30 days.
- **Live trading activity.** Who is trading right now, what they just bought or sold, and the biggest open perps bets.
- **Memecoins and perps.** Spot positions on Solana and perpetual positions on Hyperliquid, long or short.
- **Follow, copy, predict.** Follow a trader, copy their buy from the same ticket with your own Solana wallet, or call who
  wins on PNL Predict.
- **A creator and trader economy.** Shareable top five and player cards, a League, clans and invites: traders build an
  audience around their record.

**This repository (built for the hackathon):** the open, runnable piece that joins PNL's trader data to CoinGecko's
market intelligence, live at [trade.pnl.social](https://trade.pnl.social). It is described below.

## The CoinGecko demo: trade.pnl.social

<p align="center">
  <img src="docs/media/demo-market-traders.png" alt="trade.pnl.social: six ranked memecoin traders' open positions marked to now by CoinGecko, the top five perps traders, the USELESS coin window with CoinGecko's figures and candles, and the copy ticket" width="900" />
  <br /><sub><b>This repository, live at trade.pnl.social.</b> Ranked traders' open memecoin positions marked to now by CoinGecko, the top of PNL's perps board, and the coin window: CoinGecko's price, market cap, liquidity, volume, holders, top-10 share, GT score, authorities and candles, with the price at PNL's read drawn on the chart. 15 December 2026, 09:57 UTC.</sub>
</p>

What you can do there, no wallet needed:

1. **See who is winning in memes.** Six open Solana positions of ranked PNL traders, as PNL read them, each marked to
   now by CoinGecko: what it holds now and the move since PNL's read, in percent and dollars, "if still held".
2. **See who is winning in perps.** The top five of PNL's perps leaderboard, live: rank, avatar, handle, venue
   (Hyperliquid), 7-day profit with the time PNL read it, and the side of their first open position (LONG BTC, SHORT
   BTC). Each opens the trader's profile on pnl.meme.
3. **Pick a trader, then choose what to do.** **COPY** their buy with the ticket, **FOLLOW** them on pnl.meme,
   **PREDICT** on PNL Predict, or open the **PERPS** board. The coin opens with CoinGecko's chart and the price at PNL's
   read drawn on it.
4. **Size it and see the risk.** Pick 0.1, 0.5, 1 or 5 SOL, BUY or SELL: Jupiter's live route quote, your price against
   the price at PNL's read, your size as a share of their position, and a risk line under every quote.
5. **Open any Solana coin.** Paste a mint address: the same window, chart, facts and ticket.

**COPY ON PNL** opens the coin on pnl.meme, where the trade is signed by your own Solana wallet. The demo quotes; it never
builds or signs a transaction.

<p align="center">
  <img src="docs/media/demo-quote-risk.png" alt="The ticket copying unipcs on USELESS: COPY, FOLLOW, PREDICT and PERPS, a 0.5 SOL Jupiter route quote, price at PNL's read, share of their position, and the risk block" width="300" />
  <br /><sub><b>This repository, live at trade.pnl.social.</b> Jupiter's executable route quote for 0.5 SOL of USELESS and its risk line: price impact, size against CoinGecko's liquidity, pool against market cap, 24 h move, age of the read.</sub>
</p>

## How PNL's trader data meets CoinGecko

Four sources, each with its own job. The page names the source next to the figure.

| Source | What it supplies | What it never supplies |
| --- | --- | --- |
| **CoinGecko** (on-chain API, `solana` network) | Every memecoin market figure: live price, 24 h change, market cap, liquidity, 24 h volume, OHLCV candles, the price at the moment PNL read a position, holders and their 7-day change, top-10 share, GT score, mint and freeze authorities, latest trades, token name and image | Who the traders are, what they hold, perps figures |
| **PNL** (public traders feeds of pnl.meme) | The traders: rank, handle, avatar, board; for memecoins the coin, token amount, its value and the read time; for perps the 7-day profit, its read time and the open side | Prices: a PNL position is valued with CoinGecko's price, never its own |
| **Hyperliquid**, through PNL's perps board | The perps accounts and their positions, as PNL reads them from Hyperliquid | Anything on the memecoin side; the card says "Not CoinGecko data" |
| **Jupiter** (`lite-api.jup.ag`) | The executable route quote for an exact size: tokens out, route price, venues, the rate behind price impact; a mint's decimals when the RPC refuses | Market cap, liquidity, history |

What the demo does with CoinGecko, figure by figure:

| Figure | How it is made |
| --- | --- |
| **Live token valuation** | A position's value now = the tokens PNL read × CoinGecko's price now. All six coins and SOL in one batch request. |
| **Entry (read) price vs current price** | `npm run positions` asks CoinGecko for the 5-minute candle the read falls in; its close is the price at the read. The move = CoinGecko now ÷ CoinGecko at the read − 1, one price source on both sides. A read is a snapshot of an open position, not the trader's buy, so the page never shows an entry price it does not have. |
| **Historical OHLCV** | 72 hourly or 90 four-hour candles, with the price at PNL's read drawn as a line and the read's time as a mark. |
| **Market cap, liquidity, volume** | CoinGecko's market cap (FDV when it reports none), the top pool's reserve (what GeckoTerminal shows) and 24 h volume. |
| **Holder distribution** | Holders now and 7 days back, and the top-10 share of supply (red above 40 %). |
| **Token information** | Name, symbol, image, GT score, mint and freeze authorities (or GRADUATED with the days since, for a coin off its pump.fun curve when CoinGecko reports neither), and the buy share of the latest 300 trades. |
| **Position sizing and market risk** | Your size in dollars (SOL at CoinGecko's price) against the coin's liquidity, the pool against the market cap, the 24 h move, and your size as a share of the trader's position marked to now. |
| **Executable route quote** | Jupiter's quote for the exact size at 1 % slippage, plus a quote a twentieth of its size: price impact is how much worse the size's rate is. Above 2 % the ticket says so in red. |

Worked through with the snapshot in this repository: PNL read @unipcs (#4 on FOMO) holding 15,836,995 USELESS worth
$1,241,504 on 15 December at 03:20 UTC; CoinGecko's 5-minute close at that moment was $0.0782945 (15,836,995 × 0.0782945
= $1,239,949, within 0.2 % of PNL's figure). At 09:59 UTC CoinGecko read $0.0827193: the position holds 15,836,995 ×
0.0827193 = $1,310,025, a move of 0.0827193 ÷ 0.0782945 − 1 = +5.65 %, +$70,076 since the read, if still held.

### The CoinGecko endpoints

| Endpoint | Used for |
| --- | --- |
| `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools` | The board's six coins and SOL in one request; each coin's price, cap, liquidity, volume, 24 h change; the risk line's pool and 24 h figures. |
| `GET /onchain/networks/solana/tokens/{address}/ohlcv/{timeframe}` | The chart's candles; at build time the 5-minute candle at each read (`ohlcv/minute?aggregate=5&before_timestamp=…`). |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` and `GET /onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}?token={address}` | The same candles from the top pool, for Demo keys. |
| `GET /onchain/networks/solana/tokens/{address}/info` | HOLDERS, TOP 10 HOLD, GT SCORE, MINT · FREEZE. |
| `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=7` | The 7-day holder change. |
| `GET /onchain/networks/solana/tokens/{address}/trades` | BUY $ SHARE over the latest 300 trades. |

The holders chart and trades are paid-plan reads (Analyst and up); with a Demo key their cells show a dash and the rest
of the page still answers. Demo keys use `api.coingecko.com` with `x-cg-demo-api-key`, paid keys `pro-api.coingecko.com`
with `x-cg-pro-api-key`. The key stays on the server (a Worker secret in the live demo); the browser only calls the
page's own routes. CoinGecko is credited where its data shows: the board's note, the chart strip, the ticket's note and
the page foot, linked to [coingecko.com/en/api](https://www.coingecko.com/en/api).

Under the page sits `@pnl/market-core` ([`packages/market-core`](packages/market-core/src/index.ts)): one engine for
quotes and candles that never throws for an upstream's reason (timeouts and 429s become absent data and a cooldown),
keeps spend under the plan's per-minute limit, scrubs keys from errors, and runs on Node and Cloudflare Workers.

## How Solana is used

Every coin is a Solana mint address, validated as base58 before any request, and its market is read from its Solana
pools through CoinGecko's `solana` network. The page reads each mint's decimals from Solana (`getTokenSupply`, on any RPC
in `SOLANA_RPC_URL`) and quotes every size across Solana's pools through Jupiter. On pnl.meme the same ticket sends the
swap, signed by the trader's own Solana wallet.

## Built for Long Tail (1 to 15 December 2026)

PNL, its trader data, its rankings, its boards and its trade ticket existed before the hackathon. Everything in this
repository was written during it: the market core from 6 December (inside PNL's private repository, published here as a
standalone package on 8 December), the demo from 8 December, the perps card and the trader actions on 15 December.

| New since 1 December | Where |
| --- | --- |
| The positions builder: PNL's public feed, CoinGecko's price at each read, the snapshot written down | [`build-trades.ts`](apps/coin-page/build-trades.ts), [`positions.ts`](apps/coin-page/positions.ts), [`positions.json`](apps/coin-page/positions.json) |
| The demo's routes: the board marked to now, the coin, the facts, the ticket, the perps card | [`app.ts`](apps/coin-page/app.ts) |
| The perps card: the top of PNL's perps board, validated row by row | [`perps.ts`](apps/coin-page/perps.ts) |
| The risk line on every quote | [`risk.ts`](apps/coin-page/risk.ts) |
| The page: boards, chart with the read drawn on it, ticket with COPY · FOLLOW · PREDICT · PERPS, phone layout | [`public/index.html`](apps/coin-page/public/index.html), [`public/facts-view.js`](apps/coin-page/public/facts-view.js) |
| The same app on Cloudflare Workers, live at trade.pnl.social | [`worker.ts`](apps/coin-page/worker.ts), [`wrangler.jsonc`](apps/coin-page/wrangler.jsonc) |
| The market core: router, CoinGecko source, spend limits, candle refresh | [`packages/market-core`](packages/market-core/src) |

## Next

Not built yet, and not claimed: sizing a copy of a perps trader's position with the same risk line, the coin's
CoinGecko market next to every perps position, and the move since the read on every follow alert.

## Run it

Needs Node 22.18 or newer and a CoinGecko API key (a free Demo key works).

```sh
npm install
cp .env.example .env          # put your CoinGecko key in it
npm test                      # 122 tests, offline
npm run typecheck
npm run coin-page             # the demo on http://127.0.0.1:4400
npm run positions             # re-read the six positions from PNL's public feed (writes positions.json)
node --env-file=.env examples/quote-and-candles.ts [mint]   # the market core in a terminal
```

Deploy it to your own Cloudflare account (the Worker serves `public/` and the routes; the key is a secret):

```sh
cd apps/coin-page
npx wrangler@4 secret put COINGECKO_API_KEY
npx wrangler@4 deploy         # add --var COINGECKO_PLAN:pro for a Pro or Analyst key
```

trade.pnl.social is this Worker with a paid key and `--var COINGECKO_PLAN:pro` (a paid key sent to the Demo root is
refused, so the plan must match the key).

## What is open and what is not

Open here: the market core, the demo page and its routes, the ticket and its risk line, the perps card, the six-position
snapshot and the script that reads it.

Not here: how PNL collects, finds and ranks traders, its trader data beyond the public feeds, trade execution, the copy
trading engine, other market sources and internal APIs. They run at [pnl.meme](https://pnl.meme).

## Team

Built by [@itsmiroko](https://x.com/itsmiroko), PNL's founder.

## License

Code: [MIT](LICENSE). The PNL name and logo, the traders' pictures, the coin images and the screenshots are not covered
by the license.

Market data [powered by CoinGecko](https://www.coingecko.com/en/api).
