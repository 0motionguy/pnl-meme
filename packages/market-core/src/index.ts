import { coingeckoSource, type CoingeckoOptions } from "./coingecko.ts";
import { readConfig, type ConfigReader, type ResolvedConfig } from "./config.ts";
import { createRouter, planOrder, type MarketRouter, type QuoteOptions, type SourceOrder } from "./router.ts";
import type { CandleAsk, MarketSource } from "./source.ts";
import type { CandleInterval, CandleSeries, TokenFacts, TokenQuote, TokenRef } from "./types.ts";

/**
 * The market core's front door: one engine that every market read goes through.
 *
 *   const core = createMarketCore({ coingecko: { apiKey, plan: "demo" } });
 *   const quotes = await core.quote("sol", [mint]);
 *   const bars = await core.candles({ chain: "sol", address: mint }, "1h", { limit: 12 });
 *
 * Behind it, the router asks the sources in order, per capability: CoinGecko where the config puts it (by default first
 * for candles, and after your own sources for quotes, filling only what they left absent), and any `MarketSource` you
 * plug in. With no key, CoinGecko is never built and never asked; the order is your sources alone.
 *
 * The config is read on every call when it is a function, so it can be a live kill switch.
 */

export type MarketCoreOptions = {
  /** CoinGecko's on-chain API. Omit (or give no key) to run on your own sources alone. */
  coingecko?: CoingeckoOptions | null;
  /** Your own sources, per capability, in the order they are asked. */
  sources?: SourceOrder;
  /** Where CoinGecko sits per capability, or a function read on every call (see ./config.ts). */
  config?: ConfigReader;
  now?: () => number;
  /** Where a source that broke its contract (threw) is reported. Default: `console.warn`. */
  log?: (line: string) => void;
};

/** A candles read: the bars and their state, plus the id of the source that answered (for operators, never a wire). */
export type CandlesRead = CandleSeries & { source: string | null };

export type MarketCore = {
  /**
   * Quote addresses on one chain (`sol`, `solana`, `base`, `bsc`, `eth`). The Map contract: an ABSENT address is
   * unknown; a PRESENT one with null figures is priced at nothing. Never throws for an upstream's reason.
   */
  quote(chain: string, addresses: readonly string[], options?: QuoteOptions): Promise<Map<string, TokenQuote>>;
  /** One token's bars, from the first source that answers any. `unavailable` when none did. */
  candles(ref: TokenRef, interval: CandleInterval, ask: CandleAsk): Promise<CandlesRead>;
  /**
   * A coin's holders, score, authorities and latest trades, from CoinGecko (see TokenFacts). Null without a key, when
   * the config turns CoinGecko off, or when nothing could be read. Never throws for an upstream's reason.
   */
  facts(ref: TokenRef): Promise<TokenFacts | null>;
  /** The router and the config for this moment: what the next read will ask, in what order. */
  router(): Promise<{ router: MarketRouter; config: ResolvedConfig }>;
};

export function createMarketCore(options: MarketCoreOptions = {}): MarketCore {
  const now = options.now ?? Date.now;
  const paid: MarketSource | null = options.coingecko ? coingeckoSource({ now, ...options.coingecko }) : null;
  const base: SourceOrder = options.sources ?? {};

  async function routerNow(): Promise<{ router: MarketRouter; config: ResolvedConfig }> {
    const config = await readConfig(options.config, paid !== null);
    const routerOptions = options.log === undefined ? {} : { log: options.log };
    return { router: createRouter(planOrder(base, paid, config), routerOptions), config };
  }

  return {
    router: routerNow,

    async quote(chain, addresses, quoteOptions = {}) {
      const { router } = await routerNow();
      return router.quote(chain, addresses, quoteOptions);
    },

    async facts(ref) {
      if (paid?.facts === undefined) return null;
      const config = await readConfig(options.config, true);
      if (!config.on) return null;
      try {
        return await paid.facts(ref);
      } catch {
        return null;
      }
    },

    async candles(ref, interval, ask) {
      const { router } = await routerNow();
      const got = await router.candles(ref, interval, ask);
      if (got === null) return { status: "unavailable", interval, candles: [], asOf: null, priceKind: "dex", basis: "trade_ohlc", source: null };
      return { status: "fresh", interval, candles: got.candles, asOf: now(), priceKind: "dex", basis: "trade_ohlc", source: got.source };
    },
  };
}

export { createRouter, planOrder } from "./router.ts";
export type { CandlesAnswer, MarketRouter, QuoteOptions, RouterOptions, SourceOrder } from "./router.ts";
export { coingeckoSource, PLANS, barsFromOhlcv, factsFromInfo, holdersBeforeFromChart, quotesFromBody, tradesFromBody } from "./coingecko.ts";
export type { CoingeckoOptions, CoingeckoPlan } from "./coingecko.ts";
export { DEFAULT_USES, USE_MODES, offConfig, readConfig, resolveConfig } from "./config.ts";
export type { ConfigReader, ConfigState, MarketCoreConfig, ResolvedConfig, UseMode } from "./config.ts";
export { memoryGate, keyRing, holdUntil } from "./limits.ts";
export type { KeyRing, SourceGate } from "./limits.ts";
export { foldCandles } from "./candles-fold.ts";
export { mintCandlesWire, MINT_CANDLE_BARS, MINT_CANDLE_INTERVALS, MINT_CANDLE_WINDOW } from "./candles-wire.ts";
export type { MintCandle, MintCandleInterval, MintCandles } from "./candles-wire.ts";
export { dueCoins, refreshCandles, FIRST_WRITE_BARS, REFRESH_AFTER_MS, SHED_REST_MS } from "./refresh.ts";
export type { CandleRefresh, CandleSink, RefreshOptions } from "./refresh.ts";
export { redact } from "./redact.ts";
export { CAPABILITIES } from "./source.ts";
export type { Capability, CandleAsk, MarketSource, OnRefused } from "./source.ts";
export {
  addressKey, CANDLE_INTERVALS, INTERVAL_MS, isCandleInterval, isSolanaAddress, isTokenAddress, isTokenChain, TOKEN_CHAINS,
} from "./types.ts";
export type { Authority, Candle, CandleBasis, CandleInterval, CandleStatus, CandleSeries, TokenChain, TokenFacts, TokenQuote, TokenRef } from "./types.ts";
