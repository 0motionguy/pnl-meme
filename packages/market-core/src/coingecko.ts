import { z } from "zod";
import { readBoundedJsonResponse } from "./http.ts";
import { keyRing, KEY_REST_MS, memoryGate, type KeyRing, type SourceGate } from "./limits.ts";
import { redact } from "./redact.ts";
import type { CandleAsk, MarketSource, OnRefused } from "./source.ts";
import {
  addressKey, isSolanaAddress, isTokenAddress,
  type Authority, type Candle, type CandleInterval, type TokenChain, type TokenFacts, type TokenQuote, type TokenRef,
} from "./types.ts";

/**
 * CoinGecko's on-chain API as a market source.
 *
 * Two capabilities: `quote` (tokens/multi, a batch of addresses per request, each token's top pool included) and
 * `candles` (OHLCV bars, down to 15 seconds on plans that serve a token's own bars, up to 1,000 bars a request,
 * `before_timestamp` for history). It is built only with a key: no key, no source, no request.
 *
 * Beside them, outside the router, `facts`: a coin's GeckoTerminal score, holders and top-10 share, mint and freeze
 * authorities (tokens/{address}/info), its holder count a week back (holders_chart) and how its latest trades lean
 * (tokens/{address}/trades). The last two are paid-plan reads; on a Demo key their figures stay null.
 *
 * Plans. `pro` keys call the pro root with `x-cg-pro-api-key`, 50 addresses a batch, and read a token's own OHLCV.
 * `demo` keys call the public root with `x-cg-demo-api-key`, 30 addresses a batch, and read the bars of the token's top
 * pool instead (the Demo plan serves pool OHLCV only): the top pool comes from the quote's own answer when the token was
 * quoted lately, else from one token lookup, and is remembered for an hour. A `pro` key whose plan refuses the token
 * OHLCV (error code 10005) moves to the pool path the same way.
 *
 * Every request, in this order, and nothing is sent when a step says no:
 *   1. the endpoint is not marked as outside the plan (an answer with error code 10005 marks it for 24 h);
 *   2. the source is not cooling down (a 429 holds it for its Retry-After, 60 to 900 s);
 *   3. the minute's budget has room (`perMinute`, under the plan's own rate limit, because every request counts toward
 *      the minute, refusals included);
 *   4. a key is free (keys rotate round-robin; a refused key rests 15 minutes on its own);
 *   5. one GET with the key in its header, a 10 s deadline over the headers AND the body, a bounded body, no redirect.
 * A 5xx or a timeout costs that request only.
 *
 * Untrusted input: every address passes the chain's own form before it goes into a path, and is URI-encoded; every
 * body is read under a byte cap and parsed with a schema of the documented field names; a row that does not parse is
 * dropped, never guessed.
 *
 * The key travels in the request header only. No message this file writes (a log line, an `onRefused` error) carries
 * an upstream body, a header or the key, and each passes the redactor with the keys named as secrets all the same
 * (coingecko.test.ts proves it). A failure answers the address ABSENT (unknown) and the candles null: never null
 * fields, never an empty list taken for "no bars".
 */

export type CoingeckoPlan = "pro" | "demo";

type PlanFacts = {
  root: string;
  header: "x-cg-pro-api-key" | "x-cg-demo-api-key";
  /** Addresses one tokens/multi request may carry. */
  batch: number;
  /** The default minute budget, kept under the plan's own rate limit. */
  perMinute: number;
  /** The plan's own rate limit: the most `perMinute` may be set to. */
  maxPerMinute: number;
  /** Whether the plan serves a token's own OHLCV (else the top pool's). */
  tokenOhlcv: boolean;
};

export const PLANS: Readonly<Record<CoingeckoPlan, PlanFacts>> = {
  pro: { root: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key", batch: 50, perMinute: 250, maxPerMinute: 2_500, tokenOhlcv: true },
  demo: { root: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key", batch: 30, perMinute: 25, maxPerMinute: 100, tokenOhlcv: false },
};

const TIMEOUT_MS = 10_000;
/** 50 tokens with their top pools is about 120 KiB; a thousand bars about 80 KiB. 2 MiB is the hard stop. */
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ERROR_BYTES = 8 * 1024;
const MAX_LIMIT = 1_000;
const UNSUPPORTED_MS = 24 * 60 * 60_000;
/** How long a token's top pool is trusted, and how many are remembered. */
const TOP_POOL_MS = 60 * 60_000;
const TOP_POOL_MAX = 5_000;

/** A chain word → the chain whose address form is checked. A chain not here is refused without a request. */
const CHAIN_OF: Readonly<Record<string, TokenChain>> = { sol: "sol", solana: "sol", base: "base", bsc: "bsc", eth: "eth", ethereum: "eth" };
/** The on-chain network id of each chain. */
const NETWORK: Readonly<Record<TokenChain, string>> = { sol: "solana", base: "base", bsc: "bsc", eth: "eth" };

type Frame = { timeframe: "second" | "minute" | "hour" | "day"; aggregate: number };
/** The OHLCV timeframe and aggregate of each interval. */
const TIMEFRAME: Readonly<Record<CandleInterval, Frame>> = {
  "15s": { timeframe: "second", aggregate: 15 },
  "1m": { timeframe: "minute", aggregate: 1 },
  "5m": { timeframe: "minute", aggregate: 5 },
  "15m": { timeframe: "minute", aggregate: 15 },
  "1h": { timeframe: "hour", aggregate: 1 },
  "4h": { timeframe: "hour", aggregate: 4 },
  "1d": { timeframe: "day", aggregate: 1 },
};

/** The endpoints a plan can refuse, each marked on its own. */
type Endpoint = "quote" | "candles:token" | "candles:pool" | "token" | "facts:info" | "facts:holders" | "facts:trades";

/* ── the schemas (documented field names; numbers arrive as strings or numbers) ─────────────────────────────────── */

/**
 * A figure. Upstream sends some as long decimal strings (wrapped SOL's `total_reserve_in_usd` runs past 120 digits), so
 * a string may be up to 512 characters, and a figure that does not fit reads as absent instead of dropping its whole row.
 */
const numeric = z.union([z.string().max(512), z.number()]).nullish().catch(null);
const text = (max: number) => z.string().max(max).nullish();

const tokenRow = z.object({
  id: z.string().max(200),
  attributes: z.object({
    address: z.string().min(1).max(128),
    name: text(200),
    symbol: text(64),
    image_url: text(2_048),
    price_usd: numeric,
    fdv_usd: numeric,
    market_cap_usd: numeric,
    total_reserve_in_usd: numeric,
    volume_usd: z.object({ h24: numeric }).partial().nullish(),
  }),
  relationships: z.object({
    top_pools: z.object({ data: z.array(z.object({ id: z.string().max(200) })).max(50) }).nullish(),
  }).partial().nullish(),
});

const poolRow = z.object({
  id: z.string().max(200),
  type: z.literal("pool"),
  attributes: z.object({
    reserve_in_usd: numeric.optional(),
    price_change_percentage: z.object({ m5: numeric, h1: numeric, h6: numeric, h24: numeric }).partial().nullish(),
    transactions: z.object({ h24: z.object({ buys: numeric, sells: numeric }).partial().nullish() }).partial().nullish(),
  }),
});

const MAX_BATCH = Math.max(PLANS.pro.batch, PLANS.demo.batch);
const multiBody = z.object({ data: z.array(z.unknown()).max(MAX_BATCH), included: z.array(z.unknown()).max(MAX_BATCH * 20).nullish() });
const singleBody = z.object({ data: z.unknown() });

const ohlcvBody = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.array(z.number().nullable()).min(5).max(8)).max(MAX_LIMIT) }) }),
  meta: z.object({
    base: z.object({ address: z.string().max(128) }).partial().nullish(),
    quote: z.object({ address: z.string().max(128) }).partial().nullish(),
  }).partial().nullish(),
});

const errorBody = z.object({ status: z.object({ error_code: z.number() }) });

/** /tokens/{address}/info: the score, holders and authorities (paid plans add the holders and the score details). */
const infoBody = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string().min(1).max(128),
      gt_score: numeric,
      holders: z.object({
        count: numeric,
        distribution_percentage: z.object({ top_10: numeric }).partial().nullish(),
      }).partial().nullish(),
      mint_authority: text(128),
      freeze_authority: text(128),
      developer_holding_percentage: numeric,
      launchpad_details: z.object({ completed: z.boolean().nullish(), completed_at: text(64) }).partial().nullish(),
    }),
  }),
});

/** /tokens/{address}/holders_chart: the holder count over time, `[[iso time, count], ...]`, oldest first. */
const holdersChartBody = z.object({
  data: z.object({
    attributes: z.object({ token_holders_list: z.array(z.tuple([z.string().max(64), numeric])).max(5_000) }),
  }),
});

/** /tokens/{address}/trades: the latest trades in every pool of the token (up to 300). */
const tradesBody = z.object({ data: z.array(z.unknown()).max(1_000) });
const tradeRow = z.object({
  attributes: z.object({
    block_timestamp: z.string().max(64),
    kind: z.enum(["buy", "sell"]),
    volume_in_usd: numeric,
    is_anomalous: z.boolean().nullish(),
  }),
});

function num(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

const nonNegative = (value: string | number | null | undefined): number | null => {
  const n = num(value);
  return n !== null && n >= 0 ? n : null;
};

const count = (value: string | number | null | undefined): number | null => {
  const n = num(value);
  return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** A picture upstream really holds: an https address, not its placeholder. */
function picture(value: string | null | undefined): string | null {
  if (typeof value !== "string" || !value.startsWith("https://") || /\/?missing\.png(?:\?|$)/.test(value)) return null;
  return value;
}

const label = (value: string | null | undefined): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed === "" ? null : trimmed;
};

const EVM_POOL = /^0x[0-9a-fA-F]{40}(?:[0-9a-fA-F]{24})?$/;

/** A pool's address from its `<network>_<address>` id, or null when it is not the chain's form. Exported for the test. */
export function poolAddressOf(id: string, chain: TokenChain): string | null {
  const prefix = `${NETWORK[chain]}_`;
  if (!id.startsWith(prefix)) return null;
  const address = id.slice(prefix.length);
  const valid = chain === "sol" ? isSolanaAddress(address) : EVM_POOL.test(address);
  return valid ? address : null;
}

type ParsedTokens = { quotes: Map<string, TokenQuote>; topPools: Map<string, string> };

function parseTokens(rows: readonly unknown[], included: readonly unknown[], chain: TokenChain): ParsedTokens {
  const quotes = new Map<string, TokenQuote>();
  const topPools = new Map<string, string>();
  const pools = new Map<string, z.infer<typeof poolRow>["attributes"]>();
  for (const item of included) {
    const pool = poolRow.safeParse(item);
    if (pool.success) pools.set(pool.data.id, pool.data.attributes);
  }
  for (const item of rows) {
    const row = tokenRow.safeParse(item);
    if (!row.success) continue;
    const a = row.data.attributes;
    if (!isTokenAddress(chain, a.address)) continue;
    const key = addressKey(chain, a.address);
    const listed = row.data.relationships?.top_pools?.data ?? [];
    // Upstream lists the busiest pool first.
    const firstPool = listed[0] === undefined ? null : poolAddressOf(listed[0].id, chain);
    if (firstPool !== null) topPools.set(key, firstPool);
    // The top pool's figures: the first listed pool the body also includes.
    const top = listed.map((ref) => pools.get(ref.id)).find((pool) => pool !== undefined);
    const change = top?.price_change_percentage ?? {};
    const trades = top?.transactions?.h24 ?? {};
    quotes.set(key, {
      mint: a.address,
      symbol: label(a.symbol),
      name: label(a.name),
      priceUsd: nonNegative(a.price_usd),
      change24hPct: num(change.h24),
      // Upstream's own fallback: the market cap, else the fully diluted value.
      marketCapUsd: nonNegative(a.market_cap_usd) ?? nonNegative(a.fdv_usd),
      volume24hUsd: nonNegative(a.volume_usd?.h24),
      imageUrl: picture(a.image_url),
      // The top pool's reserve, the figure GeckoTerminal's pool page shows. The token's own total_reserve_in_usd is not
      // a sum of its pools (ETCHY, 9 Dec: $134K total against $179K in its one pool), so it is only the fallback.
      liquidityUsd: nonNegative(top?.reserve_in_usd) ?? nonNegative(a.total_reserve_in_usd),
      buys24h: count(trades.buys),
      sells24h: count(trades.sells),
      change5mPct: num(change.m5),
      change1hPct: num(change.h1),
      change6hPct: num(change.h6),
    });
  }
  return { quotes, topPools };
}

function parseMulti(body: unknown, chain: TokenChain): ParsedTokens {
  const envelope = multiBody.safeParse(body);
  if (!envelope.success) return { quotes: new Map(), topPools: new Map() };
  return parseTokens(envelope.data.data, envelope.data.included ?? [], chain);
}

/**
 * PURE: the quotes a tokens/multi body answers, keyed by the address's comparable form (`addressKey`). A row that does
 * not parse, or names an address of another form, is dropped: that address stays absent. Exported for the test.
 */
export function quotesFromBody(body: unknown, chain: TokenChain): Map<string, TokenQuote> {
  return parseMulti(body, chain).quotes;
}

/**
 * PURE: the bars of an OHLCV body, oldest first. Null when the body does not parse, or names another coin: as its base
 * for a token's own bars; as neither side of the pair for a pool's bars read for this token (`pair`). A row that is not
 * a positive, finite bar is dropped, and a repeated bucket is kept once. Exported for the test.
 */
export function barsFromOhlcv(body: unknown, ref: TokenRef, pair = false): Candle[] | null {
  const parsed = ohlcvBody.safeParse(body);
  if (!parsed.success) return null;
  const mine = addressKey(ref.chain, ref.address);
  const base = parsed.data.meta?.base?.address;
  const quote = parsed.data.meta?.quote?.address;
  if (pair) {
    const sides = [base, quote].filter((side): side is string => side !== undefined);
    if (sides.length > 0 && !sides.some((side) => addressKey(ref.chain, side) === mine)) return null;
  } else if (base !== undefined && addressKey(ref.chain, base) !== mine) {
    return null;
  }
  const bars = new Map<number, Candle>();
  for (const row of parsed.data.data.attributes.ohlcv_list) {
    const [t, o, h, l, c, v] = row;
    if (typeof t !== "number" || !Number.isSafeInteger(t) || t <= 0) continue;
    if (![o, h, l, c].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) continue;
    const at = t * 1000;
    bars.set(at, { t: at, o: o!, h: h!, l: l!, c: c!, v: typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null });
  }
  return [...bars.values()].sort((a, b) => a.t - b.t);
}

/** A percentage: 0 to 100, else unknown. */
const percent = (value: string | number | null | undefined): number | null => {
  const n = num(value);
  return n !== null && n >= 0 && n <= 100 ? n : null;
};

/** A time upstream states, in ms, or null. */
const timeOf = (value: string | null | undefined): number | null => {
  if (typeof value !== "string") return null;
  const t = Date.parse(value);
  return Number.isFinite(t) && t > 0 ? t : null;
};

/** Upstream answers "no" for an authority given up and "yes" (or the holder's address) for one still held. */
function authority(value: string | null | undefined): Authority {
  const raw = typeof value === "string" ? value.trim() : "";
  const v = raw.toLowerCase();
  if (v === "no") return "renounced";
  if (v === "yes" || (raw !== "" && isSolanaAddress(raw))) return "held";
  return null;
}

type InfoFacts = Pick<TokenFacts, "score" | "holders" | "top10Pct" | "devPct" | "mintAuthority" | "freezeAuthority" | "graduatedAt">;

/** PURE: the facts a token info body states, or null when it does not parse or names another coin. Exported for the test. */
export function factsFromInfo(body: unknown, ref: TokenRef): InfoFacts | null {
  const parsed = infoBody.safeParse(body);
  if (!parsed.success) return null;
  const a = parsed.data.data.attributes;
  if (addressKey(ref.chain, a.address) !== addressKey(ref.chain, ref.address)) return null;
  const launch = a.launchpad_details;
  return {
    score: percent(a.gt_score),
    holders: count(a.holders?.count),
    top10Pct: percent(a.holders?.distribution_percentage?.top_10),
    devPct: percent(a.developer_holding_percentage),
    mintAuthority: authority(a.mint_authority),
    freezeAuthority: authority(a.freeze_authority),
    graduatedAt: launch?.completed === true ? timeOf(launch.completed_at) : null,
  };
}

/** PURE: the oldest holder count of a holders chart body and when it was counted, or null. Exported for the test. */
export function holdersBeforeFromChart(body: unknown): { count: number; at: number } | null {
  const parsed = holdersChartBody.safeParse(body);
  if (!parsed.success) return null;
  let oldest: { count: number; at: number } | null = null;
  for (const [when, value] of parsed.data.data.attributes.token_holders_list) {
    const at = timeOf(when);
    const n = count(value);
    if (at === null || n === null) continue;
    if (oldest === null || at < oldest.at) oldest = { count: n, at };
  }
  return oldest;
}

/**
 * PURE: how the latest trades of a trades body lean. An anomalous trade, or one that does not parse, is left out; null
 * when none is left. `minutes` is the span from the oldest to the newest trade counted, at least 1. Exported for the test.
 */
export function tradesFromBody(body: unknown): TokenFacts["trades"] {
  const parsed = tradesBody.safeParse(body);
  if (!parsed.success) return null;
  let buys = 0, sells = 0, buyUsd = 0, sellUsd = 0, first = Infinity, last = -Infinity;
  for (const item of parsed.data.data) {
    const row = tradeRow.safeParse(item);
    if (!row.success || row.data.attributes.is_anomalous === true) continue;
    const a = row.data.attributes;
    const at = timeOf(a.block_timestamp);
    if (at === null) continue;
    const usd = nonNegative(a.volume_in_usd) ?? 0;
    if (a.kind === "buy") { buys += 1; buyUsd += usd; } else { sells += 1; sellUsd += usd; }
    first = Math.min(first, at);
    last = Math.max(last, at);
  }
  const total = buys + sells;
  if (total === 0) return null;
  return { count: total, minutes: Math.max(1, Math.round((last - first) / 60_000)), buys, sells, buyUsd, sellUsd };
}

/** Whether the pool OHLCV path serves an interval (no seconds; minute 1/5/15, hour 1/4/12, day 1). */
const POOL_FRAMES: ReadonlySet<CandleInterval> = new Set(["1m", "5m", "15m", "1h", "4h", "1d"]);

/* ── the request ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** Why a request was not answered. A `stop` reason holds for every later request of the same call. `plan` says the
 *  plan refused this endpoint (another endpoint may still answer). */
type Refusal = { ok: false; reason: string; stop: boolean; plan: boolean };
type Answer = { ok: true; body: unknown } | Refusal;

export type CoingeckoOptions = {
  /** One key, or several to rotate round-robin. No key, no source. */
  apiKey: string | readonly string[];
  plan: CoingeckoPlan;
  /** The API root; the plan's when not given. Not a plain https address, no source. */
  baseUrl?: string;
  /** Requests a minute this source may send; the plan's default when not given, bounded by the plan's rate limit. */
  perMinute?: number;
  fetch?: typeof fetch;
  now?: () => number;
  /** The budget, cooldown and plan marks; in memory when not given (see ./limits.ts). */
  gate?: SourceGate;
  /** Where refusals are told; `console.warn` when not given. Every line is redacted first. */
  log?: (line: string) => void;
};

function rootOf(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** CoinGecko as a market source, or null without a key, with an unknown plan, or with an API root that is not https. */
export function coingeckoSource(options: CoingeckoOptions): MarketSource | null {
  if (typeof options.plan !== "string" || !Object.hasOwn(PLANS, options.plan)) return null;
  const facts = PLANS[options.plan];
  const keys = (typeof options.apiKey === "string" ? [options.apiKey] : [...(options.apiKey ?? [])])
    .filter((key): key is string => typeof key === "string")
    .map((key) => key.trim())
    .filter((key) => key !== "");
  const root = rootOf(options.baseUrl ?? facts.root);
  if (keys.length === 0 || root === null) return null;

  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const perMinute = Math.min(facts.maxPerMinute, Math.max(1, Math.trunc(Number.isFinite(options.perMinute) ? options.perMinute! : facts.perMinute)));
  const gate = options.gate ?? memoryGate({ perMinute, now });
  const ring: KeyRing = keyRing(keys, now);
  const topPools = new Map<string, { pool: string; until: number }>();

  /** Every message this source writes, cleaned with the keys named as secrets. */
  const clean = (value: string): string => redact(value, keys);
  const log = options.log ?? ((line: string) => console.warn(line));
  const refuse = (reason: string, stop: boolean, plan = false): Refusal => ({ ok: false, reason: clean(reason), stop, plan });
  const warn = (what: string, reason: string): void => log(clean(`[market-core] coingecko ${what} not answered: ${reason}`));

  /** A gate step that fails to read refuses the request: never spend on a step that could not be checked. */
  const step = async (check: () => boolean | Promise<boolean>): Promise<boolean | null> => {
    try { return await check(); } catch { return null; }
  };

  async function request(path: string, endpoint: Endpoint): Promise<Answer> {
    const unsupported = await step(() => gate.unsupported(endpoint));
    if (unsupported !== false) return refuse(unsupported === null ? "the plan mark could not be read" : "not in the plan (marked for 24 h)", true, unsupported === true);
    const isHeld = await step(() => gate.held());
    if (isHeld !== false) return refuse(isHeld === null ? "the cooldown could not be read" : "cooling down after a 429", true);
    const claimed = await step(() => gate.claim());
    if (claimed !== true) return refuse(claimed === null ? "the minute's budget could not be read" : "the minute's budget is spent", true);
    const key = ring.next();
    if (key === undefined) return refuse("every key is resting after a refusal", true);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      let response: Response;
      try {
        response = await doFetch(`${root}${path}`, {
          headers: { accept: "application/json", [facts.header]: key },
          signal: controller.signal,
          // "manual", not "error": Cloudflare Workers refuse "error" outright. A 3xx is never followed; it is refused
          // below with every other non-2xx status.
          redirect: "manual",
        });
      } catch {
        return refuse(controller.signal.aborted ? "timed out" : "could not be reached", false);
      }
      const status = response.status;
      if (status === 401 || status === 403) {
        const detail = await readBoundedJsonResponse(response, MAX_ERROR_BYTES, { signal: controller.signal }).catch(() => null);
        const code = detail?.ok ? errorBody.safeParse(detail.value) : null;
        if (code?.success && code.data.status.error_code === 10005) {
          // Plan-restricted: this endpoint, not the key. Marked for a day and never retried in a loop.
          await Promise.resolve(gate.markUnsupported(endpoint, now() + UNSUPPORTED_MS)).catch(() => undefined);
          return refuse(`not in the plan (${status}, code 10005)`, true, true);
        }
        // A refused key rests on its own; the call stops only when no key is left.
        ring.rest(key, now() + KEY_REST_MS);
        return refuse(`refused with ${status}: that key rests`, ring.available() === 0);
      }
      if (status < 200 || status > 299) {
        // A refusal's body is never read: released, so the socket goes back to the pool.
        await response.body?.cancel().catch(() => undefined);
        if (status !== 429) return refuse(`answered ${status}`, false);
        await Promise.resolve(gate.hold(response.headers.get("retry-after"))).catch(() => undefined);
        return refuse("rate limited (429): cooling down", true);
      }
      const body = await readBoundedJsonResponse(response, MAX_BYTES, { signal: controller.signal });
      if (!body.ok) return refuse(body.reason === "too_large" ? "answered a body over the cap" : "answered a body that is not JSON", false);
      return { ok: true, body: body.value };
    } catch {
      return refuse(controller.signal.aborted ? "timed out" : "failed while reading", false);
    } finally {
      clearTimeout(timer);
    }
  }

  function rememberPool(key: string, pool: string): void {
    topPools.delete(key);
    topPools.set(key, { pool, until: now() + TOP_POOL_MS });
    while (topPools.size > TOP_POOL_MAX) {
      const oldest = topPools.keys().next().value;
      if (oldest === undefined) break;
      topPools.delete(oldest);
    }
  }

  /** The token's top pool: remembered from a recent quote or lookup, else one token lookup. Null when none answers. */
  async function topPoolOf(ref: TokenRef, network: string): Promise<string | null> {
    const key = addressKey(ref.chain, ref.address);
    const held = topPools.get(key);
    if (held !== undefined && held.until > now()) return held.pool;
    const answer = await request(`/onchain/networks/${network}/tokens/${encodeURIComponent(key)}?include=top_pools`, "token");
    if (!answer.ok) {
      warn("token lookup", answer.reason);
      return null;
    }
    const envelope = singleBody.safeParse(answer.body);
    if (!envelope.success) return null;
    const found = parseTokens([envelope.data.data], [], ref.chain).topPools.get(key);
    if (found === undefined) return null;
    rememberPool(key, found);
    return found;
  }

  function ohlcvQuery(frame: Frame, ask: CandleAsk): string {
    const limit = Math.min(MAX_LIMIT, Math.max(1, Math.trunc(Number.isFinite(ask.limit) ? ask.limit : 1)));
    const before = ask.before !== undefined && Number.isFinite(ask.before) && ask.before > 0 ? `&before_timestamp=${Math.floor(ask.before / 1000)}` : "";
    return `aggregate=${frame.aggregate}&limit=${limit}&currency=usd${before}`;
  }

  return {
    id: "coingecko",
    can: new Set(["quote", "candles"]),

    async quote(chainWord: string, addresses: readonly string[], onRefused?: OnRefused) {
      const out = new Map<string, TokenQuote>();
      const chain = typeof chainWord === "string" ? CHAIN_OF[chainWord.trim().toLowerCase()] : undefined;
      if (chain === undefined) return out;
      // Each address once, in its comparable form, remembered in the caller's own spelling.
      const asked = new Map<string, string>();
      for (const address of addresses) {
        if (typeof address !== "string" || !isTokenAddress(chain, address)) continue;
        const key = addressKey(chain, address);
        if (!asked.has(key)) asked.set(key, address);
      }
      const keys = [...asked.keys()];
      for (let start = 0; start < keys.length; start += facts.batch) {
        const batch = keys.slice(start, start + facts.batch);
        const answer = await request(`/onchain/networks/${NETWORK[chain]}/tokens/multi/${batch.map(encodeURIComponent).join(",")}?include=top_pools`, "quote");
        if (!answer.ok) {
          warn("quote", answer.reason);
          // A stop reason refuses every later batch as well; they are told as refused, never asked.
          const refused = answer.stop ? keys.slice(start) : batch;
          onRefused?.(refused.map((k) => asked.get(k)!), new Error(`market quote not answered: ${answer.reason}`));
          if (answer.stop) break;
          continue;
        }
        const wanted = new Set(batch);
        const parsed = parseMulti(answer.body, chain);
        for (const [key, pool] of parsed.topPools) if (wanted.has(key)) rememberPool(key, pool);
        for (const [key, quote] of parsed.quotes) {
          if (!wanted.has(key)) continue;
          const original = asked.get(key)!;
          out.set(original, { ...quote, mint: original });
        }
      }
      return out;
    },

    async candles(ref: TokenRef, interval: CandleInterval, ask: CandleAsk) {
      const network = NETWORK[ref.chain];
      const frame = TIMEFRAME[interval];
      if (network === undefined || frame === undefined || !isTokenAddress(ref.chain, ref.address)) return null;
      const address = addressKey(ref.chain, ref.address);

      // A token's own bars, where the plan serves them.
      if (facts.tokenOhlcv && (await step(() => gate.unsupported("candles:token"))) === false) {
        const answer = await request(`/onchain/networks/${network}/tokens/${encodeURIComponent(address)}/ohlcv/${frame.timeframe}?${ohlcvQuery(frame, ask)}`, "candles:token");
        if (answer.ok) return barsFromOhlcv(answer.body, ref);
        warn("candles", answer.reason);
        if (!answer.plan) return null;
      }

      // Else the bars of the token's top pool, priced in this token.
      if (!POOL_FRAMES.has(interval)) return null;
      const pool = await topPoolOf(ref, network);
      if (pool === null) return null;
      const answer = await request(
        `/onchain/networks/${network}/pools/${encodeURIComponent(pool)}/ohlcv/${frame.timeframe}?${ohlcvQuery(frame, ask)}&token=${encodeURIComponent(address)}`,
        "candles:pool",
      );
      if (!answer.ok) {
        warn("pool candles", answer.reason);
        return null;
      }
      return barsFromOhlcv(answer.body, ref, true);
    },

    async facts(ref: TokenRef) {
      const network = NETWORK[ref.chain];
      if (network === undefined || !isTokenAddress(ref.chain, ref.address)) return null;
      const base = `/onchain/networks/${network}/tokens/${encodeURIComponent(addressKey(ref.chain, ref.address))}`;
      // Three reads, one after another: a stop reason (cooldown, spent budget, no key) ends the rest unasked. A read the
      // plan refuses (the holders chart and the token's trades are paid-plan reads) leaves its figures null.
      const reads: Array<[string, Endpoint]> = [[`${base}/info`, "facts:info"], [`${base}/holders_chart?days=7`, "facts:holders"], [`${base}/trades`, "facts:trades"]];
      const bodies: unknown[] = [];
      for (const [path, endpoint] of reads) {
        const answer = await request(path, endpoint);
        if (answer.ok) { bodies.push(answer.body); continue; }
        warn(endpoint, answer.reason);
        bodies.push(undefined);
        if (answer.stop && !answer.plan) break;
      }
      const [infoRaw, chartRaw, tradesRaw] = bodies;
      const info = infoRaw === undefined ? null : factsFromInfo(infoRaw, ref);
      const before = chartRaw === undefined ? null : holdersBeforeFromChart(chartRaw);
      const trades = tradesRaw === undefined ? null : tradesFromBody(tradesRaw);
      if (info === null && before === null && trades === null) return null;
      return {
        address: ref.address,
        score: info?.score ?? null,
        holders: info?.holders ?? null,
        holdersBefore: before?.count ?? null,
        holdersBeforeAt: before?.at ?? null,
        top10Pct: info?.top10Pct ?? null,
        devPct: info?.devPct ?? null,
        mintAuthority: info?.mintAuthority ?? null,
        freezeAuthority: info?.freezeAuthority ?? null,
        graduatedAt: info?.graduatedAt ?? null,
        trades,
        asOf: now(),
      };
    },
  };
}
