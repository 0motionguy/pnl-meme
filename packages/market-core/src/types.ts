/**
 * The market core's shapes.
 *
 * Provider-neutral on purpose: no vendor name is ever a value a reader prints. A source's id may be kept (in a store, a
 * log line) but it never reaches a wire answer; the wire says what KIND of price it carries (`priceKind`).
 */

/** Short chain words. Solana is first-class; the EVM chains are the ones CoinGecko's on-chain API serves here. */
export type TokenChain = "sol" | "base" | "bsc" | "eth";
export const TOKEN_CHAINS: readonly TokenChain[] = ["sol", "base", "bsc", "eth"];
export type TokenRef = { chain: TokenChain; address: string };

/**
 * One token's quote. The Map contract every quote answer keeps: an ABSENT address is unknown (no source could answer
 * it); a PRESENT address with null fields is known and priced at nothing. Only the first is ever handed to another
 * source.
 */
export type TokenQuote = {
  mint: string;
  symbol: string | null;
  name: string | null;
  priceUsd: number | null;
  change24hPct: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  imageUrl: string | null;
  liquidityUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  change5mPct: number | null;
  change1hPct: number | null;
  change6hPct: number | null;
};

/** Who may still mint or freeze the token: given up, still held, or not stated upstream. */
export type Authority = "renounced" | "held" | null;

/**
 * What a coin is beyond its price: who holds it, how it is scored, who can still change it, and how its latest trades lean.
 * Every figure is null when upstream did not state it; the whole read is null when it could not be made at all.
 */
export type TokenFacts = {
  address: string;
  /** The on-chain data provider's own 0 to 100 score of the token (pool, transactions, creation, info, holders). */
  score: number | null;
  holders: number | null;
  /** The holder count about seven days back, and when it was counted (ms). */
  holdersBefore: number | null;
  holdersBeforeAt: number | null;
  /** Share of the supply the ten largest holders hold, in percent. */
  top10Pct: number | null;
  /** Share the developer's wallet holds, in percent. */
  devPct: number | null;
  mintAuthority: Authority;
  freezeAuthority: Authority;
  /** Whether the token left its launchpad's curve, and when (ms). */
  graduatedAt: number | null;
  /** The latest trades upstream lists (anomalous ones left out): how many, over how many minutes, and how they lean. */
  trades: { count: number; minutes: number; buys: number; sells: number; buyUsd: number; sellUsd: number } | null;
  asOf: number;
};

export type CandleInterval = "15s" | "1m" | "5m" | "15m" | "1h" | "4h" | "1d";
export const CANDLE_INTERVALS: readonly CandleInterval[] = ["15s", "1m", "5m", "15m", "1h", "4h", "1d"];
export const INTERVAL_MS: Readonly<Record<CandleInterval, number>> = {
  "15s": 15_000,
  "1m": 60_000,
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
};
export const isCandleInterval = (value: unknown): value is CandleInterval =>
  typeof value === "string" && (CANDLE_INTERVALS as readonly string[]).includes(value);

/** One bar: `t` is the bucket's start in ms; prices in USD; `v` the bucket's USD volume, null when the source states none. */
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number | null };

/**
 * Four states, the same a perpetuals chart uses, so a client can treat a coin's chart and a perp's alike:
 * `fresh` (answered, recent), `stale` (bars held but old), `unavailable` (no bars), `unsupported` (not this interval).
 */
export type CandleStatus = "fresh" | "stale" | "unavailable" | "unsupported";

/**
 * How the bars were made: `trade_ohlc` from a source's own bars; `minute_samples` folded from sampled prices, one a
 * minute (never full OHLCV, and the wire says so).
 */
export type CandleBasis = "trade_ohlc" | "minute_samples";

export type CandleSeries = {
  status: CandleStatus;
  interval: CandleInterval;
  /** Ascending by `t`. */
  candles: Candle[];
  /** When the bars were observed (ms), or null when none were. */
  asOf: number | null;
  /** The kind of price: a DEX pool's traded price. Never a provider's name. */
  priceKind: "dex";
  basis: CandleBasis;
};

/* ── addresses ───────────────────────────────────────────────────────────────────────────────────────────────── */

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/**
 * The 32 bytes a Solana address names, or null. The strong check for a trust boundary: the common `{32,44}` base58
 * regex alone admits strings that decode to 31 or 33 bytes.
 */
export function solanaAddressBytes(address: string): Uint8Array | null {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return null;
  let value = 0n;
  for (const char of address) value = value * 58n + BigInt(BASE58.indexOf(char));
  const bytes: number[] = [];
  for (; value > 0n; value >>= 8n) bytes.unshift(Number(value & 0xffn));
  // Each leading "1" is one zero byte.
  const leadingZeroes = address.match(/^1*/)?.[0].length ?? 0;
  if (leadingZeroes + bytes.length !== 32) return null;
  return Uint8Array.from([...Array<number>(leadingZeroes).fill(0), ...bytes]);
}

export function isSolanaAddress(address: string): boolean {
  return solanaAddressBytes(address) !== null;
}

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

const isSolanaWord = (chain: string): boolean => chain === "sol" || chain === "solana";

/**
 * A Solana mint that decodes to 32 bytes, or `0x` and 40 hex on an EVM chain. The gate before any address reaches a
 * URL (each is still `encodeURIComponent`-ed there).
 */
export function isTokenAddress(chain: string, address: string): boolean {
  if (typeof address !== "string") return false;
  if (isSolanaWord(chain)) return isSolanaAddress(address);
  return EVM_ADDRESS.test(address);
}

/** One token's comparable key: a Solana mint as it is (base58 is case-sensitive), an EVM address lower-cased
 *  (upstreams echo EVM addresses in either case). */
export function addressKey(chain: string, address: string): string {
  return isSolanaWord(chain) ? address : address.toLowerCase();
}

export const isTokenChain = (value: unknown): value is TokenChain =>
  typeof value === "string" && (TOKEN_CHAINS as readonly string[]).includes(value);
