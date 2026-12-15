import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, SOL } from "./app.ts";
import type { Position } from "./positions.ts";

/**
 * The coin page's API end to end, offline: `fetch` is a fake that answers CoinGecko, the Solana RPC, Jupiter and PNL's
 * perps board from tables, and records what was asked. No request leaves the process.
 */
const COIN = "HcRLc9F6ZbNbBrTm5k9V3LdfhbJbYSDuN5LnaHTTpump";
const COIN2 = "GM8Eys3xRZTyfK4qgVqGxdVyWJJfYRCbqgyw9dnQpump";
const PRICES: Record<string, string> = { [COIN]: "0.02", [COIN2]: "0.001", [SOL]: "200" };
const position = (mint: string, tokens: number, priceAtReadUsd: number): Position => ({
  id: mint.slice(0, 4), handle: mint.slice(0, 4), rank: 2, board: "FOMO", face: null, coin: "C", mint,
  tokens, readAt: "2026-12-08T19:19:16.788Z", valueUsdAtRead: tokens * priceAtReadUsd, pnlUsdAtRead: 0, priceAtReadUsd,
});

let asked: { url: string; body?: string }[];
beforeEach(() => {
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push({ url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("/tokens/multi/")) {
      const mints = decodeURIComponent(url.split("/tokens/multi/")[1]!.split("?")[0]!).split(",");
      return Response.json({
        data: mints.filter((m) => PRICES[m]).map((m) => ({
          id: `solana_${m}`, type: "token",
          attributes: { address: m, name: "Coin", symbol: "COIN", price_usd: PRICES[m], market_cap_usd: "8000000", total_reserve_in_usd: "400000" },
          relationships: { top_pools: { data: [] } },
        })),
        included: [],
      });
    }
    if (url.endsWith(`/tokens/${COIN}/info`)) {
      return Response.json({ data: { attributes: {
        address: COIN, gt_score: 70.9, holders: { count: 29_706, distribution_percentage: { top_10: "17.8" } }, mint_authority: "no", freeze_authority: "no",
      } } });
    }
    if (url.includes(`/tokens/${COIN}/holders_chart`)) return Response.json({ data: { attributes: { token_holders_list: [["2026-12-02T05:00:00Z", 28_000]] } } });
    if (url.endsWith(`/tokens/${COIN}/trades`)) {
      return Response.json({ data: [
        { attributes: { block_timestamp: "2026-12-09T04:59:00Z", kind: "buy", volume_in_usd: "300", is_anomalous: false } },
        { attributes: { block_timestamp: "2026-12-09T04:57:00Z", kind: "sell", volume_in_usd: "100", is_anomalous: false } },
      ] });
    }
    if (url.startsWith("https://lite-api.jup.ag/tokens/v2/search")) {
      const mint = new URL(url).searchParams.get("query");
      return Response.json([{ id: "SomeOtherMint", decimals: 9 }, { id: mint, decimals: 6 }]);
    }
    if (url.startsWith("https://lite-api.jup.ag/")) {
      const q = new URL(url).searchParams, amount = Number(q.get("amount"));
      // the sizes the tests ask fill at fixed amounts; a small trade (under 0.1 SOL, or under 1,000 tokens) fills at the
      // pool's undisturbed rate: 10,000 / (1 - 0.031) tokens a SOL to buy, 0.0000495 SOL a token to sell. Jupiter's own
      // priceImpactPct is set far off (90 %) so a test shows the ticket does not read it.
      if (q.get("inputMint") === SOL) {
        const out = amount < 1e8 ? Math.round((amount / 1e9) * (10_000 / (1 - 0.031)) * 1e6) : 5_000_000_000;
        return Response.json({ inAmount: q.get("amount"), outAmount: String(out), priceImpactPct: "0.9", routePlan: [{ swapInfo: { label: "Pump.fun Amm" } }] });
      }
      const out = amount < 1e9 ? Math.round((amount / 1e10) * 495_000_000) : 495_000_000;
      return Response.json({ inAmount: q.get("amount"), outAmount: String(out), priceImpactPct: "0.9", routePlan: [] });
    }
    if (url === "https://pnl.meme/api/v2/traders?tab=perps&window=7d") {
      return Response.json({ rows: [{
        rank: 1, handle: "NMTD8", xUsername: "NMTD8", avatarUrl: "https://img.example/n.webp", pnl: { "7D": 1186489.9 }, pnlAt: "2026-12-15T09:35:58.751Z",
        holdings: [{ tok: "BTC L" }], perps: { ruler: "Hyperliquid", passport: "/passport/perps:0xf517639a8872e756ac98d3c65507d2ebc25cc032" },
      }] });
    }
    if (init?.method === "POST") {
      if (url.includes("refusing-rpc")) return new Response("forbidden", { status: 403 });
      return Response.json({ result: { value: { decimals: 6 } } });
    }
    throw new Error(`unexpected request ${url}`);
  }));
});

const app = (rpcUrl?: string) => createApp({ apiKey: "CG-test-key-0123456789", plan: "pro", rpcUrl, positions: [position(COIN2, 1_000_000, 0.002), position(COIN, 1_000, 0.016)] });
const get = async (handler: ReturnType<typeof createApp>, path: string, method = "GET") => {
  const r = await handler(new Request(`http://local${path}`, { method }));
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};

describe("/api/traders", () => {
  it("marks every position to CoinGecko's price now in one batch, largest value first", async () => {
    const { status, body } = await get(app(), "/api/traders");
    expect(status).toBe(200);
    expect(body.positions.map((p: any) => [p.mint, p.valueNowUsd])).toEqual([[COIN2, 1_000], [COIN, 20]]);
    expect(body.positions[1].movePct).toBeCloseTo(25, 9);
    expect(body.positions[0].movePct).toBeCloseTo(-50, 9);
    expect(asked.filter((a) => a.url.includes("/tokens/multi/"))).toHaveLength(1);
  });
});

describe("/api/ticket", () => {
  /** The amounts the ticket asked Jupiter to route, largest (the size itself) first */
  const routed = () => asked.filter((a) => a.url.startsWith("https://lite-api.jup.ag/swap"))
    .map((a) => new URL(a.url).searchParams.get("amount")!).sort((x, y) => Number(y) - Number(x));

  it("BUY spends exactly the size in lamports and states tokens, impact and the risk line", async () => {
    const { body } = await get(app(), `/api/ticket/${COIN}?side=buy&sol=0.5`);
    expect(routed()[0]).toBe("500000000");
    expect(body).toMatchObject({ ok: true, side: "buy", sol: 0.5, tokens: 5_000, venues: ["Pump.fun Amm"] });
    expect(body.impactPct).toBeCloseTo(3.1, 3);
    expect(body.risk).toMatchObject({ sizeUsd: 100, liquidityUsd: 400_000, sizeOfPoolPct: 0.025, impactHigh: true, poolOfCapPct: 5 });
  });

  it("price impact is the size's rate against a trade a twentieth of it, never Jupiter's reference figure", async () => {
    const { body } = await get(app(), `/api/ticket/${COIN}?side=buy&sol=0.5`);
    expect(routed()).toEqual(["500000000", "25000000"]);
    // Jupiter's priceImpactPct is 90 % in the fake route; the ticket's figure comes from the two rates
    expect(body.impactPct).toBeLessThan(4);
  });

  it("SELL sizes the tokens that the SOL amount is worth at CoinGecko's prices", async () => {
    const { body } = await get(app(), `/api/ticket/${COIN}?side=sell&sol=1`);
    // 1 SOL = $200 = 10,000 tokens at $0.02, in 6-decimal units
    expect(routed()[0]).toBe("10000000000");
    expect(body).toMatchObject({ ok: true, side: "sell", sol: 0.495, tokens: 10_000 });
    expect(body.impactPct).toBeCloseTo(0, 6);
  });

  it("an empty SOLANA_RPC_URL (as .env.example ships it) reads decimals from the public endpoint", async () => {
    await get(app("   "), `/api/ticket/${COIN}?side=buy&sol=0.1`);
    expect(asked.find((a) => a.body?.includes("getTokenSupply"))?.url).toBe("https://api.mainnet-beta.solana.com");
  });

  it("reads decimals from Jupiter's token list when the Solana endpoint refuses (as it does Cloudflare's addresses)", async () => {
    const { body } = await get(app("https://refusing-rpc.example"), `/api/ticket/${COIN}?side=buy&sol=0.5`);
    expect(body).toMatchObject({ ok: true, tokens: 5_000 });
    expect(asked.some((a) => a.url.startsWith("https://lite-api.jup.ag/tokens/v2/search?query="))).toBe(true);
  });

  it("refuses what it does not quote", async () => {
    const h = app();
    expect((await get(h, "/api/ticket/not-a-mint?side=buy&sol=0.5")).status).toBe(400);
    expect((await get(h, `/api/ticket/${COIN}?side=buy&sol=2`)).status).toBe(400);
    expect((await get(h, `/api/ticket/${COIN}?side=short&sol=1`)).status).toBe(400);
    expect((await get(h, "/api/traders", "POST")).status).toBe(405);
    expect((await get(h, "/api/nothing")).status).toBe(404);
    expect(asked).toEqual([]);
  });
});

describe("/api/facts", () => {
  it("serves the coin's holders, top-10 share, score, authorities and latest trades, and reads them once a minute", async () => {
    const h = app();
    const { status, body } = await get(h, `/api/facts/${COIN}`);
    expect(status).toBe(200);
    expect(body.facts).toMatchObject({
      holders: 29_706, holdersBefore: 28_000, top10Pct: 17.8, score: 70.9, mintAuthority: "renounced", freezeAuthority: "renounced",
      trades: { count: 2, minutes: 2, buys: 1, sells: 1, buyUsd: 300, sellUsd: 100 },
    });
    await get(h, `/api/facts/${COIN}`);
    expect(asked.filter((a) => a.url.includes(`/tokens/${COIN}/`))).toHaveLength(3);
  });

  it("refuses what is not a mint without asking CoinGecko", async () => {
    expect((await get(app(), "/api/facts/not-a-mint")).status).toBe(400);
    expect(asked).toEqual([]);
  });
});

describe("/api/perps", () => {
  it("serves the top of the perps board with each trader's passport, and reads the board once for repeats", async () => {
    const h = app();
    const { status, body } = await get(h, "/api/perps");
    expect(status).toBe(200);
    expect(body).toMatchObject({ window: "7d", traders: [{ rank: 1, handle: "NMTD8", venue: "Hyperliquid", pnl7dUsd: 1186489.9, position: { coin: "BTC", side: "LONG" } }] });
    expect(body.traders[0].profile).toMatch(/^https:\/\/pnl\.meme\/passport\/perps:0x/);
    await get(h, "/api/perps");
    expect(asked.filter((a) => a.url.startsWith("https://pnl.meme/api/v2/traders"))).toHaveLength(1);
  });

  it("answers 502, not a stack, when the board cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await get(app(), "/api/perps")).toEqual({ status: 502, body: { error: "the market could not be read just now" } });
  });
});
