/**
 * The coin page's API, one request handler for both ways it runs: `server.ts` on your machine (Node) and `worker.ts` on
 * Cloudflare. It uses only fetch, timers and the market core, so the same code serves both.
 *
 *   GET /api/traders              the traders board: open positions marked to now by CoinGecko
 *   GET /api/coin/:mint?tf=1h|4h  one coin: CoinGecko quote and candles
 *   GET /api/ticket/:mint?side=buy|sell&sol=0.1|0.5|1|5
 *                                 what that size does right now (Jupiter's route quote) and its risk line
 *   GET /api/facts/:mint          one coin's holders (now and a week back), top-10 share, GeckoTerminal score, mint and
 *                                 freeze authorities and how its latest trades lean: CoinGecko's token info, holders
 *                                 chart and trades (the last two need a paid key; on a Demo key they answer null)
 *   GET /api/perps                the top of PNL's perps leaderboard: Hyperliquid traders, their 7-day profit, open sides
 *
 * The page never sends a transaction from here: its buttons open the coin on pnl.meme, where the viewer's own wallet
 * signs.
 */
import { createMarketCore, isSolanaAddress, type CoingeckoPlan } from "@pnl/market-core";
import { markPosition, type Position } from "./positions.ts";
import { riskOf } from "./risk.ts";
import { pickPerps, PERPS_FEED, type PerpsRow } from "./perps.ts";

export const SOL = "So11111111111111111111111111111111111111112";
/** The ticket's sizes, in SOL: the only amounts the quote door accepts */
export const SIZES = new Set(["0.1", "0.5", "1", "5"]);
const JUPITER = "https://lite-api.jup.ag/swap/v1/quote";
const JUPITER_TOKENS = "https://lite-api.jup.ag/tokens/v2/search";
/** The chart's two frames: three days of hourly candles, or fifteen days of four-hour candles */
const FRAMES = { "1h": 72, "4h": 90 } as const;
type Frame = keyof typeof FRAMES;

export type AppOptions = {
  apiKey: string;
  plan?: string;
  /** An empty value (as .env.example ships it) means the public mainnet endpoint, never an empty address */
  rpcUrl?: string;
  positions: readonly Position[];
  now?: () => number;
};

const json = (status: number, body: unknown, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
      "x-content-type-options": "nosniff",
    },
  });

/** A small memo: the same answer for `ms`, so a busy page does not spend the API key on repeats */
function memo<T>(ms: number, now: () => number) {
  const hits = new Map<string, { at: number; value: Promise<T> }>();
  return (key: string, read: () => Promise<T>): Promise<T> => {
    const hit = hits.get(key);
    if (hit && now() - hit.at < ms) return hit.value;
    const value = read();
    hits.set(key, { at: now(), value });
    value.catch(() => hits.delete(key));
    if (hits.size > 500) hits.delete(hits.keys().next().value!);
    return value;
  };
}

export function createApp(o: AppOptions): (req: Request) => Promise<Response> {
  const now = o.now ?? Date.now;
  const plan = (o.plan?.trim().toLowerCase() || "demo") as CoingeckoPlan;
  const rpc = o.rpcUrl?.trim() || "https://api.mainnet-beta.solana.com";
  const core = createMarketCore({ coingecko: { apiKey: o.apiKey.trim(), plan } });
  const cached = {
    board: memo<unknown>(15_000, now), coin: memo<unknown>(10_000, now), facts: memo<unknown>(60_000, now), perps: memo<unknown>(120_000, now),
  };

  /**
   * A mint's decimals, read once, so the ticket can state amounts in whole tokens: from Solana itself (getTokenSupply),
   * else from Jupiter's token list (the public mainnet endpoint refuses many cloud addresses, Cloudflare's among them).
   */
  const decimals = new Map<string, number>([[SOL, 9]]);
  const valid = (d: unknown) => (Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 18 ? (d as number) : null);
  async function fromSolana(mint: string): Promise<number | null> {
    try {
      const r = await fetch(rpc, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(8_000),
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenSupply", params: [mint] }),
      });
      return valid(((await r.json()) as { result?: { value?: { decimals?: unknown } } }).result?.value?.decimals);
    } catch { return null; }
  }
  async function fromJupiter(mint: string): Promise<number | null> {
    try {
      const r = await fetch(`${JUPITER_TOKENS}?query=${encodeURIComponent(mint)}`, { signal: AbortSignal.timeout(8_000) });
      const list = (await r.json()) as { id?: unknown; decimals?: unknown }[];
      return valid(Array.isArray(list) ? list.find((t) => t.id === mint)?.decimals : null);
    } catch { return null; }
  }
  async function decimalsOf(mint: string): Promise<number | null> {
    const hit = decimals.get(mint);
    if (hit !== undefined) return hit;
    const d = (await fromSolana(mint)) ?? (await fromJupiter(mint));
    if (d !== null) decimals.set(mint, d);
    return d;
  }

  /** The traders board: every position marked to now with one batch quote */
  async function traders() {
    const quotes = await core.quote("sol", [...o.positions.map((p) => p.mint), SOL]);
    return {
      readAt: now(),
      positions: o.positions
        .map((p) => {
          const q = quotes.get(p.mint);
          return { ...markPosition(p, q?.priceUsd ?? null), coinImage: q?.imageUrl ?? null, marketCapUsd: q?.marketCapUsd ?? null };
        })
        .sort((a, b) => (b.valueNowUsd ?? -1) - (a.valueNowUsd ?? -1)),
    };
  }

  /** The coin's page data: one quote and the frame's candles, both through the market core */
  async function coin(mint: string, frame: Frame) {
    const [quotes, series] = await Promise.all([
      core.quote("sol", [mint, SOL]),
      core.candles({ chain: "sol", address: mint }, frame, { limit: FRAMES[frame] }),
    ]);
    return { quote: quotes.get(mint) ?? null, solUsd: quotes.get(SOL)?.priceUsd ?? null, candles: series.candles, status: series.status, asOf: series.asOf };
  }

  /**
   * What the ticket's size does right now, as Jupiter would route it. BUY spends exactly `sol` and says how many tokens
   * arrive. SELL sells the tokens that `sol` is worth at CoinGecko's price and says how much SOL arrives (an exact-in
   * quote, which every venue routes; exact-out is not offered by many memecoin pools). Amounts are in whole units.
   */
  async function ticket(mint: string, side: "buy" | "sell", sol: string) {
    const [d, prices] = await Promise.all([decimalsOf(mint), core.quote("sol", [mint, SOL])]);
    if (d === null) return { ok: false as const, reason: "Solana did not return this token's decimals" };
    const coinQ = prices.get(mint) ?? null, coinUsd = coinQ?.priceUsd, solUsd = prices.get(SOL)?.priceUsd ?? null;
    let amount = String(Math.round(Number(sol) * 1e9));
    if (side === "sell") {
      if (!coinUsd || !solUsd) return { ok: false as const, reason: "CoinGecko has no price to size this sale" };
      amount = BigInt(Math.round(((Number(sol) * solUsd) / coinUsd) * 10 ** d)).toString();
    }
    type Route = { inAmount?: string; outAmount?: string; priceImpactPct?: string; routePlan?: { swapInfo?: { label?: string } }[] };
    const route = (units: string) => {
      const q = new URLSearchParams(side === "buy"
        ? { inputMint: SOL, outputMint: mint, amount: units, slippageBps: "100", swapMode: "ExactIn" }
        : { inputMint: mint, outputMint: SOL, amount: units, slippageBps: "100", swapMode: "ExactIn" });
      return fetch(`${JUPITER}?${q}`, { signal: AbortSignal.timeout(8_000) });
    };
    // The size, and a trade a twentieth of it on the same route: what the size costs is how much worse its rate is than
    // the small trade's. (Jupiter's own priceImpactPct is measured against its reference price for the token, which on
    // thin memecoin pools hardly moves with the size.)
    const small = (BigInt(amount) / 20n).toString();
    const [r, rs] = await Promise.all([route(amount), small === "0" ? Promise.resolve(null) : route(small).catch(() => null)]);
    if (!r.ok) return { ok: false as const, reason: r.status === 400 ? "No route for this size" : `Route quote failed (${r.status})` };
    const j = (await r.json()) as Route;
    const s = rs?.ok ? ((await rs.json().catch(() => null)) as Route | null) : null;
    const tokens = Number(side === "buy" ? j.outAmount : j.inAmount) / 10 ** d;
    const solMoved = side === "buy" ? Number(sol) : Number(j.outAmount) / 1e9;
    const venues = [...new Set((j.routePlan ?? []).map((s) => s.swapInfo?.label).filter((x): x is string => !!x))];
    const rate = (x: Route) => Number(x.outAmount) / Number(x.inAmount);
    const ref = s ? rate(s) : Number.NaN;
    // without the small trade's quote, Jupiter's own figure is what there is
    const impactPct = Number.isFinite(ref) && ref > 0 ? Math.max(0, (1 - rate(j) / ref) * 100) : Number(j.priceImpactPct ?? 0) * 100;
    return { ok: true as const, side, sol: solMoved, tokens, impactPct, venues, risk: riskOf({ sol: Number(sol), solUsd, impactPct, quote: coinQ, readAt: now() }) };
  }

  /** The top five of PNL's perps leaderboard, as its public feed lists them now */
  async function perps() {
    const r = await fetch(PERPS_FEED, { signal: AbortSignal.timeout(8_000), headers: { accept: "application/json" } });
    if (!r.ok) throw new Error(`perps ${r.status}`);
    const body = (await r.json()) as { rows?: PerpsRow[] };
    return { readAt: now(), window: "7d", traders: pickPerps(Array.isArray(body.rows) ? body.rows : [], 5) };
  }

  return async (req: Request): Promise<Response> => {
    try {
      const url = new URL(req.url);
      if (req.method !== "GET") return json(405, { error: "GET only" });
      if (url.pathname === "/api/traders") return json(200, await cached.board("board", traders), 15);
      if (url.pathname === "/api/perps") return json(200, await cached.perps("perps", perps), 60);
      const m = /^\/api\/(coin|ticket|facts)\/([^/]+)$/.exec(url.pathname);
      if (!m) return json(404, { error: "not found" });
      const mint = decodeURIComponent(m[2]!);
      if (!isSolanaAddress(mint)) return json(400, { error: "not a Solana mint address" });
      if (m[1] === "coin") {
        const frame: Frame = url.searchParams.get("tf") === "4h" ? "4h" : "1h";
        return json(200, await cached.coin(`${mint}:${frame}`, () => coin(mint, frame)), 10);
      }
      if (m[1] === "facts") return json(200, { facts: await cached.facts(mint, () => core.facts({ chain: "sol", address: mint })) }, 60);
      const side = url.searchParams.get("side"), sol = url.searchParams.get("sol") ?? "";
      if ((side !== "buy" && side !== "sell") || !SIZES.has(sol)) return json(400, { error: "side is buy or sell; sol is 0.1, 0.5, 1 or 5" });
      return json(200, await ticket(mint, side, sol));
    } catch {
      return json(502, { error: "the market could not be read just now" });
    }
  };
}
