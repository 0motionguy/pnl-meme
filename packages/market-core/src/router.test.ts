import { describe, expect, it, vi } from "vitest";
import { resolveConfig } from "./config.ts";
import { createRouter, planOrder } from "./router.ts";
import type { MarketSource } from "./source.ts";
import type { Candle, TokenQuote } from "./types.ts";

/**
 * The router. What it must hold:
 *   - the first source is asked with the caller's list exactly as given;
 *   - an ABSENT address is unknown and a PRESENT one with null fields is priced at nothing: only the first is handed on;
 *   - no source is ever asked for an address an earlier source already answered;
 *   - candles come from the first source with bars, and a refusing source costs only its own turn.
 */

const MINT_A = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const MINT_B = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const MINT_C = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";

const quote = (mint: string, over: Partial<TokenQuote> = {}): TokenQuote => ({
  mint, symbol: "FILL", name: "Fill", priceUsd: 1, change24hPct: null, marketCapUsd: 10, volume24hUsd: null, imageUrl: null,
  liquidityUsd: null, buys24h: null, sells24h: null, change5mPct: null, change1hPct: null, change6hPct: null, ...over,
});

/** A quote source answering from a fixed map and recording every list it was asked. */
function fixedQuote(id: string, answers: Record<string, TokenQuote>) {
  const asked: string[][] = [];
  const source: MarketSource = {
    id,
    can: new Set(["quote"]),
    quote: vi.fn(async (_chain: string, addresses: readonly string[]) => {
      asked.push([...addresses]);
      return new Map(addresses.filter((a) => answers[a] !== undefined).map((a) => [a, answers[a]!]));
    }),
  };
  return { source, asked };
}

const silent = { log: () => undefined };

describe("the quote with one source", () => {
  it("asks it once with the caller's list as given, repeats included, and returns its answer as it is", async () => {
    const only = fixedQuote("only", { [MINT_A]: quote(MINT_A, { priceUsd: 0.5 }), [MINT_C]: quote(MINT_C, { priceUsd: null }) });
    const out = await createRouter({ quote: [only.source] }).quote("sol", [MINT_A, "unknownmint", MINT_B, MINT_C, MINT_C]);
    expect(only.asked).toEqual([[MINT_A, "unknownmint", MINT_B, MINT_C, MINT_C]]);
    expect([...out.keys()]).toEqual([MINT_A, MINT_C]);
    // The absent mint stayed absent; the null price stayed a present row priced at nothing.
    expect(out.has("unknownmint")).toBe(false);
    expect(out.get(MINT_C)?.priceUsd).toBeNull();
  });

  it("passes the caller's refusal callback through to the source", async () => {
    const refusing: MarketSource = {
      id: "refusing",
      can: new Set(["quote"]),
      quote: async (_chain, addresses, onRefused) => { onRefused?.([...addresses], new Error("upstream refused (502)")); return new Map(); },
    };
    const refused: string[][] = [];
    const out = await createRouter({ quote: [refusing] }).quote("sol", [MINT_A], { onRefused: (a) => refused.push(a) });
    expect(out.size).toBe(0);
    expect(refused).toEqual([[MINT_A]]);
  });
});

describe("absent versus null, and never asking twice", () => {
  it("hands a later source only the addresses still absent; a present null is never re-asked or overwritten", async () => {
    const first = fixedQuote("first", { [MINT_A]: quote(MINT_A, { symbol: "A1" }), [MINT_B]: quote(MINT_B, { priceUsd: null, symbol: "B1" }) });
    const fill = fixedQuote("fill", { [MINT_A]: quote(MINT_A, { symbol: "A2" }), [MINT_B]: quote(MINT_B, { symbol: "B2" }), [MINT_C]: quote(MINT_C, { symbol: "C2" }) });
    const router = createRouter({ quote: [first.source, fill.source] });
    const out = await router.quote("sol", [MINT_A, MINT_B, MINT_C, MINT_C]);

    expect(first.asked).toEqual([[MINT_A, MINT_B, MINT_C, MINT_C]]);
    expect(fill.asked).toEqual([[MINT_C]]);
    expect(out.get(MINT_A)?.symbol).toBe("A1");
    expect(out.get(MINT_B)).toMatchObject({ symbol: "B1", priceUsd: null });
    expect(out.get(MINT_C)?.symbol).toBe("C2");
  });

  it("asks no later source once every address is present", async () => {
    const first = fixedQuote("first", { [MINT_A]: quote(MINT_A) });
    const fill = fixedQuote("fill", {});
    await createRouter({ quote: [first.source, fill.source] }).quote("sol", [MINT_A]);
    expect(fill.asked).toEqual([]);
  });

  it("reads an EVM address in either case as one token, so a fill never asks for what the first source echoed lower-cased", async () => {
    const upper = "0xCEb8c0480A34375691A3ac54E18D88a9F26b7777";
    const first: MarketSource = { id: "first", can: new Set(["quote"]), quote: async () => new Map([[upper.toLowerCase(), quote(upper.toLowerCase())]]) };
    const fill = fixedQuote("fill", { [upper]: quote(upper) });
    const out = await createRouter({ quote: [first, fill.source] }).quote("bsc", [upper]);
    expect(fill.asked).toEqual([]);
    expect([...out.keys()]).toEqual([upper.toLowerCase()]);
  });

  it("a source that throws costs its own answer only, is reported as a refusal, and its message is redacted", async () => {
    const broken: MarketSource = { id: "broken", can: new Set(["quote"]), quote: async () => { throw new Error("boom api_key=CG-abcdefgh12345678"); } };
    const fill = fixedQuote("fill", { [MINT_A]: quote(MINT_A) });
    const refused: string[][] = [];
    const lines: string[] = [];
    const out = await createRouter({ quote: [broken, fill.source] }, { log: (line) => lines.push(line) }).quote("sol", [MINT_A], { onRefused: (a) => refused.push(a) });
    expect(out.has(MINT_A)).toBe(true);
    expect(refused).toEqual([[MINT_A]]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("quote source broken threw");
    expect(lines[0]).not.toContain("CG-abcdefgh12345678");
  });
});

describe("candles through the router", () => {
  const bar = (t: number): Candle => ({ t, o: 1, h: 2, l: 0.5, c: 1.5, v: 10 });
  const candleSource = (id: string, answer: Candle[] | null | Error) => ({
    id,
    can: new Set(["candles"]),
    candles: vi.fn(async () => { if (answer instanceof Error) throw answer; return answer; }),
  }) satisfies MarketSource;

  it("takes the first source with bars and asks no further", async () => {
    const a = candleSource("a", [bar(1)]), b = candleSource("b", [bar(2)]);
    expect(await createRouter({ candles: [a, b] }).candles({ chain: "sol", address: MINT_A }, "5m", { limit: 96 })).toEqual({ source: "a", candles: [bar(1)] });
    expect(b.candles).not.toHaveBeenCalled();
  });

  it("passes a source that could not read, read none, or threw", async () => {
    const sources = [candleSource("null", null), candleSource("empty", []), candleSource("throws", new Error("x")), candleSource("ok", [bar(3)])];
    expect(await createRouter({ candles: sources }, silent).candles({ chain: "sol", address: MINT_A }, "5m", { limit: 96 })).toEqual({ source: "ok", candles: [bar(3)] });
    expect(await createRouter({ candles: sources.slice(0, 3) }, silent).candles({ chain: "sol", address: MINT_A }, "5m", { limit: 96 })).toBeNull();
  });

  it("never asks a source for a capability it does not declare", async () => {
    const quoteOnly = fixedQuote("q", {});
    expect(createRouter({ candles: [quoteOnly.source] }).sourcesFor("candles")).toEqual([]);
  });
});

describe("the order the config asks for", () => {
  const ownQuote = fixedQuote("own-quote", {}).source;
  const ownCandles: MarketSource = { id: "own-candles", can: new Set(["candles"]), candles: async () => null };
  const paid: MarketSource = { id: "paid", can: new Set(["quote", "candles"]), quote: async () => new Map(), candles: async () => null };
  const base = { quote: [ownQuote], candles: [ownCandles] };
  const ids = (order: ReturnType<typeof planOrder>) => Object.fromEntries(Object.entries(order).map(([cap, list]) => [cap, list!.map((s) => s.id)]));

  it("is your own order, unchanged, when the config is off or there is no paid source", () => {
    expect(ids(planOrder(base, paid, resolveConfig(null, false)))).toEqual({ quote: ["own-quote"], candles: ["own-candles"] });
    expect(ids(planOrder(base, paid, resolveConfig({ on: false }, true)))).toEqual({ quote: ["own-quote"], candles: ["own-candles"] });
    expect(ids(planOrder(base, null, resolveConfig(null, true)))).toEqual({ quote: ["own-quote"], candles: ["own-candles"] });
  });

  it("puts the paid source first for candles and after your sources for the quote, by default", () => {
    expect(ids(planOrder(base, paid, resolveConfig(null, true)))).toEqual({ quote: ["own-quote", "paid"], candles: ["paid", "own-candles"] });
  });

  it("follows each capability on its own", () => {
    expect(ids(planOrder(base, paid, resolveConfig({ uses: { quote: "off" } }, true)))).toEqual({ quote: ["own-quote"], candles: ["paid", "own-candles"] });
    expect(ids(planOrder(base, paid, resolveConfig({ uses: { candles: "off" } }, true)))).toEqual({ quote: ["own-quote", "paid"], candles: ["own-candles"] });
    expect(ids(planOrder(base, paid, resolveConfig({ uses: { candles: "fill", quote: "primary" } }, true)))).toEqual({ quote: ["paid", "own-quote"], candles: ["own-candles", "paid"] });
  });

  it("serves a capability from the paid source alone when you plug in nothing for it", () => {
    expect(ids(planOrder({}, paid, resolveConfig(null, true)))).toEqual({ quote: ["paid"], candles: ["paid"] });
  });
});
