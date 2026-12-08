/**
 * A PNL coin page, small: a Solana coin's market from the market core (CoinGecko), its chart, and the trade ticket
 * with a live route quote. Run it, open http://127.0.0.1:4400, pick a coin.
 *
 *   COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo node apps/coin-page/server.ts
 *
 * Above it, the traders board: four real buys from PNL's leaderboard, each marked to now by CoinGecko. Pick one and the
 * page opens its coin, draws the trader's entry on the chart and turns the ticket into a copy of that buy.
 *
 * What it shows is what pnl.meme's coin page shows: price, market cap, liquidity, 24 h flow, hourly candles, and a
 * ticket of 0.1 / 0.5 / 1 / 5 SOL that tells you, before you press anything, what that size buys or sells right now
 * (Jupiter's route quote, keyless). Signing and sending the swap happen on pnl.meme with your own wallet: the ticket's
 * button opens the coin there. This page never builds or signs a transaction.
 */
import { createServer, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { createMarketCore, isSolanaAddress, type CoingeckoPlan } from "@pnl/market-core";

const PORT = Number(process.env.PORT) || 4400;
const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
const plan = (process.env.COINGECKO_PLAN?.trim().toLowerCase() || "demo") as CoingeckoPlan;
if (!apiKey) { console.error("Set COINGECKO_API_KEY (a free Demo key works) and, for a paid key, COINGECKO_PLAN=pro."); process.exit(1); }

const core = createMarketCore({ coingecko: { apiKey, plan } });
const SOL = "So11111111111111111111111111111111111111112";
/** The ticket's sizes, in SOL: the only amounts the quote door accepts */
const SIZES = new Set(["0.1", "0.5", "1", "5"]);
/** An empty value (as .env.example ships it) means the default, never an empty address */
const RPC = process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
const JUPITER = "https://lite-api.jup.ag/swap/v1/quote";

const here = new URL(".", import.meta.url);
const send = (res: ServerResponse, status: number, body: unknown, type = "application/json") => {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(typeof body === "string" || body instanceof Buffer ? body : JSON.stringify(body));
};

/** A mint's decimals, read once from Solana itself (getTokenSupply), so the ticket can state amounts in whole tokens */
const decimals = new Map<string, number>([[SOL, 9]]);
async function decimalsOf(mint: string): Promise<number | null> {
  const hit = decimals.get(mint);
  if (hit !== undefined) return hit;
  try {
    const r = await fetch(RPC, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8_000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenSupply", params: [mint] }),
    });
    const d = Number(((await r.json()) as { result?: { value?: { decimals?: number } } }).result?.value?.decimals);
    if (!Number.isInteger(d) || d < 0 || d > 18) return null;
    decimals.set(mint, d);
    return d;
  } catch { return null; }
}

/** The chart's two frames: three days of hourly candles, or fifteen days of four-hour candles */
const FRAMES = { "1h": 72, "4h": 90 } as const;
type Frame = keyof typeof FRAMES;

/** The coin's page data: one quote and the frame's candles, both through the market core */
async function coin(mint: string, frame: Frame) {
  const [quotes, series] = await Promise.all([
    core.quote("sol", [mint, SOL]),
    core.candles({ chain: "sol", address: mint }, frame, { limit: FRAMES[frame] }),
  ]);
  return { quote: quotes.get(mint) ?? null, solUsd: quotes.get(SOL)?.priceUsd ?? null, candles: series.candles, status: series.status, asOf: series.asOf };
}

type Trade = { id: string; handle: string; rank: number; board: string; coin: string; mint: string; side: "buy"; sizeUsd: number; entryCapUsd: number; openedAt: number | null; face: string };
const TRADES = (JSON.parse(await readFile(new URL("trades.json", here), "utf8")) as { trades: Trade[] }).trades;
const FACES = new Set(TRADES.map((t) => t.face));

/**
 * The traders board: each trade marked to now by CoinGecko. A coin's supply is its market cap over its price, so the
 * buy's market cap gives the buy's price, and the move since is the cap now over the cap then. One batch request.
 */
async function traders() {
  const quotes = await core.quote("sol", TRADES.map((t) => t.mint));
  return TRADES.map((t) => {
    const q = quotes.get(t.mint);
    const capNow = q?.marketCapUsd ?? null, priceNow = q?.priceUsd ?? null;
    const move = capNow && t.entryCapUsd ? capNow / t.entryCapUsd - 1 : null;
    return {
      ...t,
      coinImage: q?.imageUrl ?? null,
      capNowUsd: capNow,
      entryPriceUsd: priceNow && capNow ? (priceNow * t.entryCapUsd) / capNow : null,
      priceNowUsd: priceNow,
      pnlPct: move === null ? null : move * 100,
      pnlUsd: move === null ? null : t.sizeUsd * move,
    };
  }).sort((a, b) => (b.pnlPct ?? -Infinity) - (a.pnlPct ?? -Infinity));
}

/**
 * What the ticket's size does right now, as Jupiter would route it. BUY spends exactly `sol` and says how many tokens
 * arrive. SELL sells the tokens that `sol` is worth at CoinGecko's price and says how much SOL arrives (an exact-in
 * quote, which every venue routes; exact-out is not offered by many memecoin pools). Amounts are in whole units.
 */
async function ticket(mint: string, side: "buy" | "sell", sol: string) {
  const d = await decimalsOf(mint);
  if (d === null) return { ok: false as const, reason: "Solana did not return this token's decimals" };
  let amount = String(Math.round(Number(sol) * 1e9));
  if (side === "sell") {
    const prices = await core.quote("sol", [mint, SOL]);
    const coinUsd = prices.get(mint)?.priceUsd, solUsd = prices.get(SOL)?.priceUsd;
    if (!coinUsd || !solUsd) return { ok: false as const, reason: "CoinGecko has no price to size this sale" };
    amount = BigInt(Math.round(((Number(sol) * solUsd) / coinUsd) * 10 ** d)).toString();
  }
  const q = new URLSearchParams(side === "buy"
    ? { inputMint: SOL, outputMint: mint, amount, slippageBps: "100", swapMode: "ExactIn" }
    : { inputMint: mint, outputMint: SOL, amount, slippageBps: "100", swapMode: "ExactIn" });
  const r = await fetch(`${JUPITER}?${q}`, { signal: AbortSignal.timeout(8_000) });
  if (!r.ok) return { ok: false as const, reason: r.status === 400 ? "No route for this size" : `Route quote failed (${r.status})` };
  const j = (await r.json()) as { inAmount?: string; outAmount?: string; priceImpactPct?: string; routePlan?: { swapInfo?: { label?: string } }[] };
  const tokens = Number(side === "buy" ? j.outAmount : j.inAmount) / 10 ** d;
  const solMoved = side === "buy" ? Number(sol) : Number(j.outAmount) / 1e9;
  const venues = [...new Set((j.routePlan ?? []).map((s) => s.swapInfo?.label).filter((x): x is string => !!x))];
  return { ok: true as const, side, sol: solMoved, tokens, impactPct: Number(j.priceImpactPct ?? 0) * 100, venues };
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method !== "GET") return send(res, 405, { error: "GET only" });
    if (url.pathname === "/") return send(res, 200, await readFile(new URL("page.html", here)), "text/html; charset=utf-8");
    if (url.pathname === "/logo.png") return send(res, 200, await readFile(new URL("../../assets/pnl-badge.png", here)), "image/png");
    const face = /^\/faces\/([a-z0-9]+\.webp)$/i.exec(url.pathname)?.[1];
    if (face) return FACES.has(face) ? send(res, 200, await readFile(new URL(`faces/${face}`, here)), "image/webp") : send(res, 404, { error: "not found" });
    if (url.pathname === "/api/traders") return send(res, 200, await traders());
    const m = /^\/api\/(coin|ticket)\/([^/]+)$/.exec(url.pathname);
    if (!m) return send(res, 404, { error: "not found" });
    const mint = decodeURIComponent(m[2]!);
    if (!isSolanaAddress(mint)) return send(res, 400, { error: "not a Solana mint address" });
    if (m[1] === "coin") return send(res, 200, await coin(mint, url.searchParams.get("tf") === "4h" ? "4h" : "1h"));
    const side = url.searchParams.get("side"), sol = url.searchParams.get("sol") ?? "";
    if ((side !== "buy" && side !== "sell") || !SIZES.has(sol)) return send(res, 400, { error: "side is buy or sell; sol is 0.1, 0.5, 1 or 5" });
    return send(res, 200, await ticket(mint, side, sol));
  } catch {
    send(res, 502, { error: "the market could not be read just now" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`PNL coin page on http://127.0.0.1:${PORT} (CoinGecko ${plan})`));
