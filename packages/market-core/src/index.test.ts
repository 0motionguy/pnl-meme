import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMarketCore, type MarketSource, type TokenQuote } from "./index.ts";

/**
 * The front door. What it must hold:
 *   - no key: CoinGecko is never built, never asked; the order is your sources alone;
 *   - a key: CoinGecko joins in the config's order; asked only for what your quote source left ABSENT by default;
 *   - the config is read per call, so `on: false` (or a reader that throws) stops the next read from spending.
 * No request leaves the process: `fetch` is a fake that refuses unless a test scripts it.
 */

const A = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const B = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const NOW = Date.parse("2026-12-06T10:00:30.000Z");
const row = (mint: string, over: Partial<TokenQuote> = {}): TokenQuote => ({
  mint, symbol: "SYM", name: "Name", priceUsd: 1, change24hPct: null, marketCapUsd: 10, volume24hUsd: null, imageUrl: null,
  liquidityUsd: null, buys24h: null, sells24h: null, change5mPct: null, change1hPct: null, change6hPct: null, ...over,
});

function fixed(id: string, answers: Record<string, TokenQuote>) {
  const asked: { chain: string; addresses: string[] }[] = [];
  const source: MarketSource = {
    id,
    can: new Set(["quote"]),
    quote: vi.fn(async (chain: string, addresses: readonly string[]) => {
      asked.push({ chain, addresses: [...addresses] });
      return new Map(addresses.filter((a) => answers[a] !== undefined).map((a) => [a, answers[a]!]));
    }),
  };
  return { source, asked };
}

const multi = (mint: string, price: string) => ({
  data: [{ id: `solana_${mint}`, type: "token", attributes: { address: mint, name: "Coin", symbol: "COIN", price_usd: price }, relationships: { top_pools: { data: [] } } }],
  included: [],
});

let fetchSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchSpy = vi.fn(async () => { throw new Error("no request may leave this test"); });
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("createMarketCore without a key", () => {
  it("asks your source alone, with the caller's list as given, and never builds CoinGecko", async () => {
    const own = fixed("own", { [A]: row(A, { priceUsd: 0.5 }) });
    const core = createMarketCore({ sources: { quote: [own.source] } });
    const answer = await core.quote("sol", [A, B, A]);
    expect([...answer.keys()]).toEqual([A]);
    expect(own.asked).toEqual([{ chain: "sol", addresses: [A, B, A] }]);
    const { router, config } = await core.router();
    expect(config).toMatchObject({ on: false, state: "no_key" });
    expect(router.sourcesFor("quote").map((s) => s.id)).toEqual(["own"]);
    expect(router.sourcesFor("candles")).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("answers candles unavailable when nothing can read them", async () => {
    const core = createMarketCore();
    expect(await core.candles({ chain: "sol", address: A }, "1h", { limit: 12 }))
      .toEqual({ status: "unavailable", interval: "1h", candles: [], asOf: null, priceKind: "dex", basis: "trade_ohlc", source: null });
  });
});

describe("createMarketCore with a key", () => {
  it("asks CoinGecko only for what your source left absent, and keeps your source's answers", async () => {
    const own = fixed("own", { [A]: row(A, { priceUsd: null }) });
    const urls: string[] = [];
    const core = createMarketCore({
      now: () => NOW,
      sources: { quote: [own.source] },
      coingecko: {
        apiKey: "CG-test-key-0123456789", plan: "pro", log: () => undefined,
        fetch: (async (input: string | URL | Request) => { urls.push(String(input)); return Response.json(multi(B, "2")); }) as typeof fetch,
      },
    });
    const answer = await core.quote("solana", [A, B]);
    // A is PRESENT unpriced in your source's answer: priced at nothing, never re-asked or overwritten.
    expect(answer.get(A)?.priceUsd).toBeNull();
    expect(answer.get(B)?.priceUsd).toBe(2);
    expect(urls).toEqual([`https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/multi/${B}?include=top_pools`]);
  });

  it("serves the quote from CoinGecko alone when you plug in nothing, and reads candles first from it", async () => {
    const core = createMarketCore({
      now: () => NOW,
      coingecko: {
        apiKey: "CG-test-key-0123456789", plan: "pro", log: () => undefined,
        fetch: (async (input: string | URL | Request) => {
          const url = String(input);
          if (url.includes("/ohlcv/")) {
            return Response.json({ data: { attributes: { ohlcv_list: [[NOW / 1000 - 3600, 1, 2, 0.5, 1.5, 100]] } }, meta: { base: { address: A } } });
          }
          return Response.json(multi(A, "3"));
        }) as typeof fetch,
      },
    });
    expect((await core.quote("sol", [A])).get(A)?.priceUsd).toBe(3);
    const read = await core.candles({ chain: "sol", address: A }, "1h", { limit: 12 });
    expect(read).toEqual({
      status: "fresh", interval: "1h", asOf: NOW, priceKind: "dex", basis: "trade_ohlc", source: "coingecko",
      candles: [{ t: NOW - 3_600_000, o: 1, h: 2, l: 0.5, c: 1.5, v: 100 }],
    });
  });

  it("reads the config on every call: a kill switch stops the next read, and a reader that throws never spends", async () => {
    let on = true;
    const urls: string[] = [];
    const core = createMarketCore({
      config: () => ({ on }),
      coingecko: {
        apiKey: "CG-test-key-0123456789", plan: "demo", log: () => undefined,
        fetch: (async (input: string | URL | Request) => { urls.push(String(input)); return Response.json(multi(A, "1")); }) as typeof fetch,
      },
    });
    expect((await core.quote("sol", [A])).size).toBe(1);
    on = false;
    expect((await core.quote("sol", [A])).size).toBe(0);
    expect(urls).toHaveLength(1);

    const broken = createMarketCore({
      config: () => { throw new Error("flag store down"); },
      coingecko: { apiKey: "CG-test-key-0123456789", plan: "demo", fetch: fetchSpy as unknown as typeof fetch },
    });
    expect((await broken.quote("sol", [A])).size).toBe(0);
    expect((await broken.router()).config).toMatchObject({ on: false, state: "unreadable" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps CoinGecko out of a capability whose mode is off", async () => {
    const own = fixed("own", {});
    const core = createMarketCore({
      sources: { quote: [own.source] },
      config: { uses: { quote: "off" } },
      coingecko: { apiKey: "CG-test-key-0123456789", plan: "pro", fetch: fetchSpy as unknown as typeof fetch },
    });
    expect((await core.quote("sol", [A])).size).toBe(0);
    const { router } = await core.router();
    expect(router.sourcesFor("quote").map((s) => s.id)).toEqual(["own"]);
    expect(router.sourcesFor("candles").map((s) => s.id)).toEqual(["coingecko"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
