/**
 * Builds positions.json, the open positions the traders board shows, from PNL's public traders feed.
 *
 *   COINGECKO_API_KEY=CG-... [COINGECKO_PLAN=pro] npm run positions
 *
 * The feed (https://pnl.meme/api/network/traders, public) lists ranked traders with their open holdings: the coin, the
 * tokens held, the value and the profit on the coin as PNL read them, and when. For each trader on the FOMO or PUMP board
 * this keeps the largest open Solana holding worth at least $1,000 (each coin once, so the board is not one coin), asks
 * CoinGecko for the coin's price at the moment of the read (its 5-minute candle), and saves the trader's picture. The
 * page then marks each position to now: tokens held times CoinGecko's price now.
 *
 * The PNL Social entry's four traders and their four coins are left out: that entry shows their trades, this one shows
 * other traders in other coins.
 */
import { writeFile, mkdir } from "node:fs/promises";
import { createMarketCore, isSolanaAddress, type CoingeckoPlan } from "@pnl/market-core";
import { pickPositions, type FeedRow } from "./positions.ts";

const FEED = "https://pnl.meme/api/network/traders?limit=100";
const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
const plan = (process.env.COINGECKO_PLAN?.trim().toLowerCase() || "demo") as CoingeckoPlan;
if (!apiKey) { console.error("Set COINGECKO_API_KEY (a free Demo key works)."); process.exit(1); }
const core = createMarketCore({ coingecko: { apiKey, plan } });
const here = new URL(".", import.meta.url);

const feed = (await (await fetch(FEED, { signal: AbortSignal.timeout(20_000) })).json()) as { readAt: string; rows: FeedRow[] };
// The PNL Social entry's four traders and four coins (JOB, SI, CLAUDIA, STONK): this board shows neither.
const CASE_TRADERS = ["tvmx", "midmighty", "niuniu255431", "aurelius"];
const CASE_COINS = [
  "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump", "DEW9dSN6QpWyNthphCpMmAbZP1Q4cEKR9xQXAri98WDP",
  "2j5SaS7xy776qCBpyPQbZjyQSAtKiFgrwjfErthnW2ZM", "6GmAFSYs4gk3FDao5FzzySQpPZaWsa4rUJHacpMpUNgx",
];
const picked = pickPositions(feed.rows, { exclude: CASE_TRADERS, excludeMints: CASE_COINS, minValueUsd: 1_000, perCoin: 1, max: 8 });
console.log(`feed read ${feed.readAt}: ${feed.rows.length} traders, ${picked.length} positions picked`);

const quotes = await core.quote("sol", picked.map((p) => p.mint));
const positions = [];
await mkdir(new URL("public/faces/", here), { recursive: true });
for (const p of picked) {
  const at = Date.parse(p.readAt);
  // the 5-minute candle the read falls in; its close is CoinGecko's price at the read
  const bars = await core.candles({ chain: "sol", address: p.mint }, "5m", { before: at + 5 * 60_000, limit: 6 });
  const bar = [...bars.candles].reverse().find((b) => b.t <= at);
  const q = quotes.get(p.mint);
  if (!bar || !q?.symbol || !isSolanaAddress(p.mint)) { console.log(`skip @${p.handle}: CoinGecko has no ${bar ? "symbol" : "candle at the read"}`); continue; }
  let face: string | null = null;
  if (p.avatarUrl?.startsWith("https://")) {
    const r = await fetch(p.avatarUrl, { signal: AbortSignal.timeout(15_000) });
    const type = r.headers.get("content-type") ?? "";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("jpeg") || type.includes("jpg") ? "jpg" : null;
    const body = Buffer.from(await r.arrayBuffer());
    if (r.ok && ext && body.length < 400_000) {
      face = `${p.handle.toLowerCase().replace(/[^a-z0-9_]/g, "")}.${ext}`;
      await writeFile(new URL(`public/faces/${face}`, here), body);
    }
  }
  positions.push({
    id: `${p.handle.toLowerCase()}-${q.symbol.toLowerCase()}`, handle: p.handle, rank: p.rank, board: p.board, face,
    coin: q.symbol, mint: p.mint, tokens: p.tokens, readAt: p.readAt,
    valueUsdAtRead: Math.round(p.valueUsd * 100) / 100, pnlUsdAtRead: Math.round(p.pnlUsd * 100) / 100, priceAtReadUsd: bar.c,
  });
  console.log(`@${p.handle} #${p.rank} ${p.board}: ${q.symbol} ${Math.round(p.tokens)} tokens, $${Math.round(p.valueUsd)} at ${p.readAt}, CoinGecko ${bar.c}`);
}

const about = "Open Solana positions of ranked PNL traders, as PNL's public traders feed read them (" + FEED.split("?")[0] +
  "): tokens held, the position's value and the profit on the coin at readAt. priceAtReadUsd is CoinGecko's price at that moment (the close of its 5-minute candle). Built by apps/coin-page/build-trades.ts.";
await writeFile(new URL("positions.json", here), JSON.stringify({ about, feedReadAt: feed.readAt, positions }, null, 2) + "\n");
console.log(`wrote apps/coin-page/positions.json (${positions.length} positions)`);
