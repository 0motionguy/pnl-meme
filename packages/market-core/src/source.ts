import type { Candle, CandleInterval, TokenFacts, TokenQuote, TokenRef } from "./types.ts";

/**
 * One market source, as the core sees it. A source states what it can answer (`can`) and implements those methods only.
 *
 * Every method keeps one contract: it never throws for an upstream's failure. A quote leaves an address it could not
 * answer ABSENT (unknown), never null; candles answer null when the source could not read them, an empty list when it
 * read none. (The router still survives a source that breaks the contract and throws: it costs that source's turn only.)
 *
 * `id` is for the operator (a log line, a store column), never for a wire answer.
 *
 * Plug in your own: anything that implements this interface can sit in the router's order, before or after CoinGecko.
 */
export type Capability = "quote" | "candles";
export const CAPABILITIES: readonly Capability[] = ["quote", "candles"];

/** How many bars, and optionally only bars before `before` (ms), for history. */
export type CandleAsk = { before?: number; limit: number };

/** Told about each batch a source refused: its addresses and the reason. */
export type OnRefused = (addresses: string[], error: unknown) => void;

export interface MarketSource {
  readonly id: string;
  readonly can: ReadonlySet<Capability>;
  /**
   * Quote addresses on one chain. `chain` is the word the caller holds (`sol`, `solana`, `base`, `bsc`, `eth`, ...). A
   * source that has no path for the chain answers an empty map without a request.
   */
  quote?(chain: string, addresses: readonly string[], onRefused?: OnRefused): Promise<Map<string, TokenQuote>>;
  candles?(ref: TokenRef, interval: CandleInterval, ask: CandleAsk): Promise<Candle[] | null>;
  /**
   * A coin's holders, score, authorities and latest trades. Outside the router: only a source that has the read offers
   * it, and the core asks CoinGecko for it directly. Null when nothing could be read.
   */
  facts?(ref: TokenRef): Promise<TokenFacts | null>;
}
