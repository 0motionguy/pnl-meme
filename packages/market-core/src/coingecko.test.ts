import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { barsFromOhlcv, coingeckoSource, poolAddressOf, quotesFromBody, type CoingeckoOptions } from "./coingecko.ts";
import type { SourceGate } from "./limits.ts";

/**
 * CoinGecko as a source, on the documented response shapes: tokens/multi with `include=top_pools`, a token's and a
 * pool's OHLCV, the plan-restricted 401 with error code 10005. The values are made up. No request leaves the process:
 * `fetch` is a fake in every test.
 */

const KEY = "CG-unit-test-secret-0123456789abcdef";
const KEY_2 = "CG-unit-test-second-0123456789abcdef";
const MASKED = `${KEY.slice(0, 4)}****${KEY.slice(-4)}`;
const ROOT = "https://pro-api.coingecko.com/api/v3";
const DEMO_ROOT = "https://api.coingecko.com/api/v3";
const NOW = Date.parse("2026-12-06T10:00:30.000Z");
const MINT_A = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
const MINT_B = "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump";
const MINT_C = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const POOL_A = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";
const SOL = "So11111111111111111111111111111111111111112";
const EVM = "0xCEb8c0480A34375691A3ac54E18D88a9F26b7777";

/** A valid, made-up mint (32 bytes, base58), one per seed. */
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function fakeMint(seed: number): string {
  let value = 200n;
  for (let i = 1; i < 32; i++) value = (value << 8n) | BigInt(i === 30 ? (seed >> 8) & 0xff : i === 31 ? seed & 0xff : (i * 37) & 0xff);
  let out = "";
  for (; value > 0n; value /= 58n) out = B58[Number(value % 58n)] + out;
  return out;
}
const mints = (from: number, length: number) => Array.from({ length }, (_, i) => fakeMint(from + i));

const tokenRow = (address: string, attributes: Record<string, unknown>, pools: string[], network = "solana") => ({
  id: `${network}_${address}`,
  type: "token",
  attributes: {
    address, coingecko_coin_id: null, decimals: 6, normalized_total_supply: "1000000000",
    total_supply: "1000000000000000", name: null, symbol: null, image_url: null, price_usd: null, fdv_usd: null, market_cap_usd: null,
    total_reserve_in_usd: null, volume_usd: { h24: null }, ...attributes,
  },
  relationships: { top_pools: { data: pools.map((id) => ({ id, type: "pool" })) } },
});

const MULTI = {
  data: [
    tokenRow(MINT_A, {
      name: "Coin A", symbol: "COINA", image_url: "https://coin-images.example-cdn.test/a.png", price_usd: "0.00123",
      fdv_usd: "1230000.5", market_cap_usd: null, total_reserve_in_usd: "45000.25", volume_usd: { h24: "98000.75" },
    }, [`solana_${POOL_A}`, "solana_POOLA2"]),
    tokenRow(MINT_B, { name: "Coin B", symbol: "COINB", image_url: "missing.png", market_cap_usd: "5000", fdv_usd: "9000" }, []),
  ],
  included: [
    {
      id: `solana_${POOL_A}`, type: "pool",
      attributes: { price_change_percentage: { m5: "0.5", h1: "-2.1", h6: "10", h24: "35.2" }, transactions: { h24: { buys: 120, sells: 80, buyers: 60, sellers: 40 } } },
    },
    { id: "solana_POOLA2", type: "pool", attributes: { price_change_percentage: { h24: "99" }, transactions: { h24: { buys: 1, sells: 1 } } } },
  ],
};

const T0 = Date.parse("2026-12-06T09:00:00.000Z") / 1000;
const ohlcv = (base: string, quote = SOL) => ({
  data: {
    id: "x", type: "ohlcv_request_response",
    attributes: {
      // Newest first, as upstream sends it; one broken row and one repeat.
      ohlcv_list: [
        [T0 + 600, 1.2, 1.4, 1.1, 1.3, 500],
        [T0 + 300, 1.1, 1.3, 1.0, 1.2, null],
        [T0 + 300, 1.1, 1.3, 1.0, 1.2, null],
        [T0 + 150, 0, 1, 1, 1, 1],
        [T0, 1.0, 1.2, 0.9, 1.1, 250],
      ],
    },
  },
  meta: { base: { address: base, name: "Coin", symbol: "COIN", coingecko_coin_id: null }, quote: { address: quote, name: "Wrapped SOL", symbol: "SOL", coingecko_coin_id: "wrapped-solana" } },
});
const OHLCV = ohlcv(MINT_A);
const THREE_BARS = [
  { t: T0 * 1000, o: 1.0, h: 1.2, l: 0.9, c: 1.1, v: 250 },
  { t: (T0 + 300) * 1000, o: 1.1, h: 1.3, l: 1.0, c: 1.2, v: null },
  { t: (T0 + 600) * 1000, o: 1.2, h: 1.4, l: 1.1, c: 1.3, v: 500 },
];

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

type FetchCall = { url: string; headers: Record<string, string> };

function fakeGate(over: Partial<SourceGate> = {}) {
  const marks = new Map<string, number>();
  return {
    claim: vi.fn<() => boolean | Promise<boolean>>(() => true),
    held: vi.fn<() => boolean | Promise<boolean>>(() => false),
    hold: vi.fn<(retryAfter: string | null) => void>(() => undefined),
    unsupported: vi.fn((capability: string) => (marks.get(capability) ?? 0) > NOW),
    markUnsupported: vi.fn((capability: string, until: number) => { marks.set(capability, until); }),
    ...over,
  };
}

function harness(answers: Array<(url: string, init: RequestInit) => Promise<Response> | Response>, extra: Partial<CoingeckoOptions> = {}, gateOver: Partial<SourceGate> = {}) {
  const calls: FetchCall[] = [];
  const gate = fakeGate(gateOver);
  const logs: string[] = [];
  const options: CoingeckoOptions = {
    apiKey: KEY,
    plan: "pro",
    now: () => NOW,
    gate,
    log: (line) => logs.push(line),
    fetch: vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
      const answer = answers[Math.min(calls.length - 1, answers.length - 1)];
      if (answer === undefined) throw new Error("no answer scripted");
      return answer(url, init ?? {});
    }) as unknown as typeof fetch,
    ...extra,
  };
  const source = coingeckoSource(options);
  if (source === null) throw new Error("the source should be built with a key");
  return { source, calls, gate, logs };
}

let logged: string[] = [];
beforeEach(() => {
  logged = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logged.push(args.map(String).join(" ")); });
  }
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe("quotesFromBody", () => {
  it("maps the documented fields onto the quote, the top pool's changes and trades included", () => {
    const quotes = quotesFromBody(MULTI, "sol");
    expect(quotes.get(MINT_A)).toEqual({
      mint: MINT_A, symbol: "COINA", name: "Coin A", priceUsd: 0.00123, change24hPct: 35.2,
      // No market cap: upstream's own fallback, the fully diluted value.
      marketCapUsd: 1230000.5, volume24hUsd: 98000.75, imageUrl: "https://coin-images.example-cdn.test/a.png", liquidityUsd: 45000.25,
      buys24h: 120, sells24h: 80, change5mPct: 0.5, change1hPct: -2.1, change6hPct: 10,
    });
    // Known to upstream with no price: PRESENT, priced at nothing; its placeholder picture is no picture.
    expect(quotes.get(MINT_B)).toMatchObject({ priceUsd: null, marketCapUsd: 5000, imageUrl: null, change24hPct: null, buys24h: null });
    // Not in the answer: ABSENT.
    expect(quotes.has(MINT_C)).toBe(false);
  });

  it("drops a row that does not parse or names an address of another form, and answers nothing for a foreign body", () => {
    const body = { data: [{ id: "x", attributes: { address: 12 } }, tokenRow("not-a-mint", { price_usd: "1" }, []), MULTI.data[0]], included: [] };
    expect([...quotesFromBody(body, "sol").keys()]).toEqual([MINT_A]);
    expect(quotesFromBody({ error: "nope" }, "sol").size).toBe(0);
    expect(quotesFromBody(null, "sol").size).toBe(0);
  });

  it("keeps a row whose figure is a very long decimal string, and reads only an unreadable figure as absent", () => {
    // Wrapped SOL's reserve arrives with 120+ digits after the point; it once dropped SOL's whole quote.
    const reserve = "16050723961." + "5".repeat(120);
    const long = tokenRow(MINT_C, { symbol: "SOL", price_usd: "59.3940014592", total_reserve_in_usd: reserve }, []);
    const silly = tokenRow(MINT_B, { symbol: "B", price_usd: "2", total_reserve_in_usd: "9".repeat(600) }, []);
    const quotes = quotesFromBody({ data: [long, silly], included: [] }, "sol");
    expect(quotes.get(MINT_C)).toMatchObject({ symbol: "SOL", priceUsd: 59.3940014592 });
    expect(quotes.get(MINT_C)?.liquidityUsd).toBeCloseTo(16050723961.56, 1);
    expect(quotes.get(MINT_B)).toMatchObject({ priceUsd: 2, liquidityUsd: null });
  });

  it("reads liquidity as the top pool's reserve, the figure GeckoTerminal shows, and the token's total only without one", () => {
    // ETCHY, 9 Dec: total_reserve_in_usd $134K, its one pool $179K. The token total is not a sum of its pools.
    const withPool = {
      data: [tokenRow(MINT_A, { price_usd: "1", total_reserve_in_usd: "133877" }, [`solana_${POOL_A}`])],
      included: [{ id: `solana_${POOL_A}`, type: "pool", attributes: { reserve_in_usd: "179195.4", price_change_percentage: {}, transactions: {} } }],
    };
    expect(quotesFromBody(withPool, "sol").get(MINT_A)?.liquidityUsd).toBe(179195.4);
    // The pool is listed but sends no reserve: the token's own figure.
    const noReserve = { ...withPool, included: [{ id: `solana_${POOL_A}`, type: "pool", attributes: { price_change_percentage: {} } }] };
    expect(quotesFromBody(noReserve, "sol").get(MINT_A)?.liquidityUsd).toBe(133877);
  });
});

describe("barsFromOhlcv", () => {
  it("answers the bars oldest first, without a broken row or a repeat", () => {
    expect(barsFromOhlcv(OHLCV, { chain: "sol", address: MINT_A })).toEqual(THREE_BARS);
  });

  it("refuses a body whose base is another coin, or that does not parse", () => {
    expect(barsFromOhlcv(OHLCV, { chain: "sol", address: MINT_B })).toBeNull();
    expect(barsFromOhlcv({ data: { attributes: { ohlcv_list: "x" } } }, { chain: "sol", address: MINT_A })).toBeNull();
  });

  it("reads a pool's bars for a token on either side of the pair, and refuses a pair it is not in", () => {
    expect(barsFromOhlcv(ohlcv(SOL, MINT_A), { chain: "sol", address: MINT_A }, true)).toEqual(THREE_BARS);
    expect(barsFromOhlcv(ohlcv(MINT_A), { chain: "sol", address: MINT_A }, true)).toEqual(THREE_BARS);
    expect(barsFromOhlcv(ohlcv(MINT_B), { chain: "sol", address: MINT_A }, true)).toBeNull();
  });
});

describe("poolAddressOf", () => {
  it("takes the address out of the network-prefixed id, in the chain's form only", () => {
    expect(poolAddressOf(`solana_${POOL_A}`, "sol")).toBe(POOL_A);
    expect(poolAddressOf("solana_POOLA2", "sol")).toBeNull();
    expect(poolAddressOf(`base_${POOL_A}`, "sol")).toBeNull();
    expect(poolAddressOf(`base_${EVM}`, "base")).toBe(EVM);
    // A 32-byte pool id, as some EVM pools carry.
    expect(poolAddressOf(`eth_0x${"ab".repeat(32)}`, "eth")).toBe(`0x${"ab".repeat(32)}`);
  });
});

describe("coingeckoSource", () => {
  it("is not built without a key, with an unknown plan, or with an API root that is not plain https: no source, no request", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    expect(coingeckoSource({ apiKey: "", plan: "pro" })).toBeNull();
    expect(coingeckoSource({ apiKey: "   ", plan: "pro" })).toBeNull();
    expect(coingeckoSource({ apiKey: [], plan: "demo" })).toBeNull();
    expect(coingeckoSource({ apiKey: KEY, plan: "enterprise" as "pro" })).toBeNull();
    expect(coingeckoSource({ apiKey: KEY, plan: "pro", baseUrl: "http://pro-api.coingecko.com/api/v3" })).toBeNull();
    expect(coingeckoSource({ apiKey: KEY, plan: "pro", baseUrl: "https://user:pw@pro-api.coingecko.com/api/v3" })).toBeNull();
    expect(coingeckoSource({ apiKey: KEY, plan: "pro", baseUrl: "not a url" })).toBeNull();
    expect(coingeckoSource({ apiKey: KEY, plan: "pro" })).not.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("quotes in batches of 50 with the key in the header only, keyed by the caller's own spelling", async () => {
    const many = [MINT_A, MINT_B, ...mints(1, 68)];
    const { source, calls, gate } = harness([() => json(200, MULTI), () => json(200, { data: [], included: [] })]);
    const quotes = await source.quote!("solana", [...many, MINT_A, "not-a-mint"]);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe(`${ROOT}/onchain/networks/solana/tokens/multi/${many.slice(0, 50).join(",")}?include=top_pools`);
    expect(calls[1]!.url).toContain(`/tokens/multi/${many.slice(50).join(",")}?include=top_pools`);
    for (const call of calls) {
      expect(call.headers["x-cg-pro-api-key"]).toBe(KEY);
      expect(call.url).not.toContain(KEY);
    }
    expect([...quotes.keys()]).toEqual([MINT_A, MINT_B]);
    // Each request claimed its minute first.
    expect(gate.claim).toHaveBeenCalledTimes(2);
  });

  it("on a demo key, calls the public root with the demo header in batches of 30", async () => {
    const many = mints(500, 45);
    const { source, calls } = harness([() => json(200, { data: [], included: [] })], { plan: "demo" });
    await source.quote!("sol", many);
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe(`${DEMO_ROOT}/onchain/networks/solana/tokens/multi/${many.slice(0, 30).join(",")}?include=top_pools`);
    expect(calls[0]!.headers["x-cg-demo-api-key"]).toBe(KEY);
    expect(calls[0]!.headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("answers an EVM address in the caller's case, and asks nothing for a chain it has no path for", async () => {
    const lower = EVM.toLowerCase();
    const body = { data: [tokenRow(lower, { price_usd: "2" }, [], "bsc")], included: [] };
    const { source, calls } = harness([() => json(200, body)]);
    const quotes = await source.quote!("bsc", [EVM]);
    expect(calls[0]!.url).toContain(`/onchain/networks/bsc/tokens/multi/${lower}?`);
    expect(quotes.get(EVM)).toMatchObject({ mint: EVM, priceUsd: 2 });
    expect((await source.quote!("tron", [EVM])).size).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("never follows a redirect, in a form Cloudflare Workers accept: a 3xx is refused, its Location never asked", async () => {
    const seen: RequestInit[] = [];
    const { source, calls, logs } = harness([(_url, init) => { seen.push(init); return new Response(null, { status: 302, headers: { location: "https://elsewhere.example/steal" } }); }]);
    const quotes = await source.quote!("sol", [MINT_A]);
    // Workers throw on redirect: "error"; "manual" hands the 3xx back unfollowed
    expect(seen[0]!.redirect).toBe("manual");
    expect(calls.map((c) => c.url)).toEqual([`${ROOT}/onchain/networks/solana/tokens/multi/${MINT_A}?include=top_pools`]);
    expect(quotes.size).toBe(0);
    expect(logs.join("\n")).toContain("answered 302");
  });

  it("cools down on a 429 and refuses every later batch without asking", async () => {
    const many = mints(100, 120);
    const { source, calls, gate } = harness([() => json(429, { status: { error_code: 429, error_message: "slow down" } }, { "retry-after": "30" })]);
    const refused: string[][] = [];
    const quotes = await source.quote!("sol", many, (addresses) => refused.push(addresses));
    expect(calls).toHaveLength(1);
    expect(gate.hold).toHaveBeenCalledWith("30");
    expect(quotes.size).toBe(0);
    expect(refused).toEqual([many]);
  });

  it("marks a plan-restricted endpoint for 24 h on error code 10005, and never asks it again in that time", async () => {
    const { source, calls, gate } = harness([() => json(401, { status: { error_code: 10005, error_message: "This endpoint is exclusive to a higher plan." } })]);
    // 15-second bars: only a token's own OHLCV serves them, so there is no pool path to move to.
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "15s", { limit: 1000 })).toBeNull();
    expect(gate.markUnsupported).toHaveBeenCalledWith("candles:token", NOW + 24 * 60 * 60_000);
    // The key is not rested and the source does not cool down for a plan mark: it is this endpoint, not the key.
    expect(gate.hold).not.toHaveBeenCalled();
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "15s", { limit: 1000 })).toBeNull();
    expect(calls).toHaveLength(1);
    // The other capability is still asked, with the same key.
    await source.quote!("sol", [MINT_A]);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers["x-cg-pro-api-key"]).toBe(KEY);
  });

  it("moves to the top pool's bars in the same read when the plan refuses a token's own, and goes there directly after", async () => {
    const restricted = () => json(401, { status: { error_code: 10005, error_message: "plan" } });
    const lookup = { data: tokenRow(MINT_A, {}, [`solana_${POOL_A}`]) };
    const { source, calls } = harness([restricted, () => json(200, lookup), () => json(200, ohlcv(SOL, MINT_A))]);
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "1h", { limit: 12 })).toEqual(THREE_BARS);
    expect(calls.map((c) => c.url.replace(ROOT, ""))).toEqual([
      `/onchain/networks/solana/tokens/${MINT_A}/ohlcv/hour?aggregate=1&limit=12&currency=usd`,
      `/onchain/networks/solana/tokens/${MINT_A}?include=top_pools`,
      `/onchain/networks/solana/pools/${POOL_A}/ohlcv/hour?aggregate=1&limit=12&currency=usd&token=${MINT_A}`,
    ]);
    await source.candles!({ chain: "sol", address: MINT_A }, "5m", { limit: 96 });
    expect(calls).toHaveLength(4);
    expect(calls[3]!.url).toContain(`/pools/${POOL_A}/ohlcv/minute?aggregate=5`);
  });

  it("answers null when the token lists no pool it can read, and asks nothing more", async () => {
    const lookup = { data: tokenRow(MINT_B, {}, []) };
    const { source, calls } = harness([() => json(200, lookup)], { plan: "demo" });
    expect(await source.candles!({ chain: "sol", address: MINT_B }, "1h", { limit: 12 })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("reads a demo key's candles from the token's top pool: one lookup, then the pool's bars priced in the token", async () => {
    const lookup = { data: tokenRow(MINT_A, { price_usd: "1" }, [`solana_${POOL_A}`]) };
    const { source, calls } = harness([() => json(200, lookup), () => json(200, ohlcv(SOL, MINT_A)), () => json(200, ohlcv(SOL, MINT_A))], { plan: "demo" });
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "1h", { limit: 12 })).toEqual(THREE_BARS);
    expect(calls.map((c) => c.url)).toEqual([
      `${DEMO_ROOT}/onchain/networks/solana/tokens/${MINT_A}?include=top_pools`,
      `${DEMO_ROOT}/onchain/networks/solana/pools/${POOL_A}/ohlcv/hour?aggregate=1&limit=12&currency=usd&token=${MINT_A}`,
    ]);
    // The pool is remembered: the next read asks the bars only.
    await source.candles!({ chain: "sol", address: MINT_A }, "5m", { limit: 96 });
    expect(calls).toHaveLength(3);
    expect(calls[2]!.url).toContain(`/pools/${POOL_A}/ohlcv/minute?aggregate=5&limit=96`);
    // Seconds are not served on the pool path: nothing is asked.
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "15s", { limit: 96 })).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it("on a demo key, a quote names the top pool, so the candles that follow cost one request", async () => {
    const { source, calls } = harness([() => json(200, MULTI), () => json(200, ohlcv(SOL, MINT_A))], { plan: "demo" });
    await source.quote!("sol", [MINT_A]);
    expect(await source.candles!({ chain: "sol", address: MINT_A }, "1h", { limit: 12 })).toEqual(THREE_BARS);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.url).toContain(`/pools/${POOL_A}/ohlcv/hour?`);
  });

  it("leaves the address ABSENT when the request times out, and still asks the next batch", async () => {
    vi.useFakeTimers({ now: NOW });
    const many = [...mints(300, 50), MINT_A, ...mints(400, 9)];
    const { source, calls } = harness([
      (_url, init) => new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
      () => json(200, MULTI),
    ]);
    const refused: { addresses: string[]; message: string }[] = [];
    const pending = source.quote!("sol", many, (addresses, error) => refused.push({ addresses, message: (error as Error).message }));
    await vi.advanceTimersByTimeAsync(10_001);
    const quotes = await pending;
    expect(calls).toHaveLength(2);
    expect(refused).toEqual([{ addresses: many.slice(0, 50), message: "market quote not answered: timed out" }]);
    expect(quotes.has(many[0]!)).toBe(false);
    expect(quotes.get(MINT_A)).toMatchObject({ priceUsd: 0.00123 });
  });

  it("sends nothing when the minute's budget, the cooldown or the plan mark says no, or a gate step cannot be read", async () => {
    for (const over of [
      { claim: vi.fn(() => false) },
      { held: vi.fn(() => true) },
      { unsupported: vi.fn(() => true) },
      { held: vi.fn(async () => { throw new Error("store down"); }) },
      { claim: vi.fn(async () => { throw new Error("store down"); }) },
    ] as Partial<SourceGate>[]) {
      const { source, calls } = harness([() => json(200, MULTI)], {}, over);
      expect((await source.quote!("sol", [MINT_A])).size).toBe(0);
      expect(await source.candles!({ chain: "sol", address: MINT_A }, "5m", { limit: 96 })).toBeNull();
      expect(calls).toHaveLength(0);
    }
  });

  it("asks a token's own bars at the interval's timeframe, with history by before_timestamp in seconds", async () => {
    const { source, calls } = harness([() => json(200, OHLCV)]);
    const bars = await source.candles!({ chain: "sol", address: MINT_A }, "15s", { limit: 5000, before: (T0 + 900) * 1000 + 999 });
    expect(calls[0]!.url).toBe(`${ROOT}/onchain/networks/solana/tokens/${MINT_A}/ohlcv/second?aggregate=15&limit=1000&currency=usd&before_timestamp=${T0 + 900}`);
    expect(bars).toHaveLength(3);
    const { source: hourly, calls: hourlyCalls } = harness([() => json(200, OHLCV)]);
    await hourly.candles!({ chain: "sol", address: MINT_A }, "4h", { limit: 96 });
    expect(hourlyCalls[0]!.url).toContain("/ohlcv/hour?aggregate=4&limit=96&currency=usd");
    expect(hourlyCalls[0]!.url).not.toContain("before_timestamp");
    // An address that is not the chain's form is never put in a path.
    expect(await hourly.candles!({ chain: "sol", address: "../../key" }, "5m", { limit: 96 })).toBeNull();
    expect(hourlyCalls).toHaveLength(1);
  });

  it("never puts the key, or its masked ends, in a refusal or a log line, whatever upstream or the transport says", async () => {
    const echo = `upstream echoed the request: x-cg-pro-api-key=${KEY} ${encodeURIComponent(KEY)}`;
    const { source, logs } = harness([
      () => json(500, { error: echo }),
      () => json(401, { status: { error_code: 10002, error_message: echo } }),
      () => { throw new Error(`socket closed while sending x-cg-pro-api-key: ${KEY}`); },
      () => new Response(`not json ${KEY}`, { status: 200 }),
      () => json(403, { status: { error_code: 10010, error_message: echo } }),
    ], { apiKey: [KEY, KEY_2] });
    const messages: string[] = [];
    const onRefused = (_addresses: string[], error: unknown) => messages.push(error instanceof Error ? `${error.message} ${error.stack ?? ""}` : String(error));
    for (let i = 0; i < 5; i++) {
      await source.quote!("sol", [MINT_A], onRefused);
      await source.candles!({ chain: "sol", address: MINT_A }, "5m", { limit: 96 }).catch((error: unknown) => messages.push(String(error)));
    }
    expect(messages.length).toBeGreaterThanOrEqual(5);
    expect(logs.length).toBeGreaterThanOrEqual(5);
    for (const line of [...messages, ...logs, ...logged]) {
      for (const key of [KEY, KEY_2]) {
        expect(line).not.toContain(key);
        expect(line).not.toContain(encodeURIComponent(key));
      }
      expect(line).not.toContain(MASKED);
    }
  });

  it("rests a refused key on its own and goes on with the next; with every key resting, nothing is sent", async () => {
    const refusedKey = () => json(401, { status: { error_code: 10002, error_message: "invalid key" } });
    const two = harness([refusedKey, () => json(200, MULTI)], { apiKey: [KEY, KEY_2] });
    await two.source.quote!("sol", [MINT_A]);
    const quotes = await two.source.quote!("sol", [MINT_A]);
    expect(two.calls.map((c) => c.headers["x-cg-pro-api-key"])).toEqual([KEY, KEY_2]);
    expect(quotes.has(MINT_A)).toBe(true);
    // The whole source does not cool down for a refused key.
    expect(two.gate.hold).not.toHaveBeenCalled();

    const one = harness([refusedKey]);
    await one.source.quote!("sol", [MINT_A]);
    await one.source.quote!("sol", [MINT_A]);
    expect(one.calls).toHaveLength(1);
  });

  it("rotates its keys round-robin", async () => {
    const { source, calls } = harness([() => json(200, { data: [], included: [] })], { apiKey: [KEY, KEY_2, KEY] });
    for (let i = 0; i < 3; i++) await source.quote!("sol", [MINT_A]);
    expect(calls.map((c) => c.headers["x-cg-pro-api-key"])).toEqual([KEY, KEY_2, KEY]);
  });

  it("keeps to its in-memory minute budget when no gate is given", async () => {
    const calls: string[] = [];
    let clock = NOW;
    const source = coingeckoSource({
      apiKey: KEY, plan: "demo", perMinute: 2, now: () => clock, log: () => undefined,
      fetch: (async (input: string | URL | Request) => { calls.push(String(input)); return json(200, { data: [], included: [] }); }) as typeof fetch,
    })!;
    for (let i = 0; i < 3; i++) await source.quote!("sol", [MINT_A]);
    expect(calls).toHaveLength(2);
    clock += 60_000;
    await source.quote!("sol", [MINT_A]);
    expect(calls).toHaveLength(3);
  });
});
