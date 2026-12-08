import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, SOL } from "./app.ts";
import type { Position } from "./positions.ts";

/**
 * The coin page's API end to end, offline: `fetch` is a fake that answers CoinGecko, the Solana RPC, Jupiter and PNL
 * Predict from tables, and records what was asked. No request leaves the process.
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
    if (url.startsWith("https://lite-api.jup.ag/tokens/v2/search")) {
      const mint = new URL(url).searchParams.get("query");
      return Response.json([{ id: "SomeOtherMint", decimals: 9 }, { id: mint, decimals: 6 }]);
    }
    if (url.startsWith("https://lite-api.jup.ag/")) {
      const q = new URL(url).searchParams;
      return q.get("inputMint") === SOL
        ? Response.json({ inAmount: q.get("amount"), outAmount: "5000000000", priceImpactPct: "0.031", routePlan: [{ swapInfo: { label: "Pump.fun Amm" } }] })
        : Response.json({ inAmount: q.get("amount"), outAmount: "495000000", priceImpactPct: "0.004", routePlan: [] });
    }
    if (url === "https://pnl.meme/api/v2/predict/markets") {
      return Response.json({ markets: [{
        slug: "a-vs-b-demo", category: "platforms", question: "Who earns more: a or b?", closesAt: "2099-01-01T00:00:00Z",
        subjects: [{ kind: "trader", name: "a", handle: "a", face: "https://img.example/a.jpg" }, { kind: "trader", name: "b", handle: "b", face: "https://img.example/b.jpg" }],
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
  it("BUY spends exactly the size in lamports and states tokens, impact and the risk line", async () => {
    const { body } = await get(app(), `/api/ticket/${COIN}?side=buy&sol=0.5`);
    const jup = new URL(asked.find((a) => a.url.startsWith("https://lite-api.jup.ag/"))!.url).searchParams;
    expect(jup.get("amount")).toBe("500000000");
    expect(body).toMatchObject({ ok: true, side: "buy", sol: 0.5, tokens: 5_000, venues: ["Pump.fun Amm"] });
    expect(body.impactPct).toBeCloseTo(3.1, 9);
    expect(body.risk).toMatchObject({ sizeUsd: 100, liquidityUsd: 400_000, sizeOfPoolPct: 0.025, impactHigh: true, poolOfCapPct: 5 });
  });

  it("SELL sizes the tokens that the SOL amount is worth at CoinGecko's prices", async () => {
    const { body } = await get(app(), `/api/ticket/${COIN}?side=sell&sol=1`);
    const jup = new URL(asked.find((a) => a.url.startsWith("https://lite-api.jup.ag/"))!.url).searchParams;
    // 1 SOL = $200 = 10,000 tokens at $0.02, in 6-decimal units
    expect(jup.get("amount")).toBe("10000000000");
    expect(body).toMatchObject({ ok: true, side: "sell", sol: 0.495, tokens: 10_000 });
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

describe("/api/predict", () => {
  it("serves one live head-to-head with its own page", async () => {
    const { body } = await get(app(), "/api/predict");
    expect(body.match).toMatchObject({ slug: "a-vs-b-demo", url: "https://pnl.meme/predict/a-vs-b-demo", devnet: true });
  });

  it("answers 502, not a stack, when the market list cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await get(app(), "/api/predict")).toEqual({ status: 502, body: { error: "the market could not be read just now" } });
  });
});
