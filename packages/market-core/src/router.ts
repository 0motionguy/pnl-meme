import type { ResolvedConfig, UseMode } from "./config.ts";
import { redact } from "./redact.ts";
import type { Capability, CandleAsk, MarketSource, OnRefused } from "./source.ts";
import { addressKey, type Candle, type CandleInterval, type TokenQuote, type TokenRef } from "./types.ts";

/**
 * The router: which source fills what, in what order.
 *
 * One ordered list of sources per capability. The rules:
 *   - a quote asks the first source for every address, and each later source ONLY for the addresses still absent: a
 *     present address (priced, or priced at nothing) is never asked again, so a fill source can never overwrite an
 *     earlier answer and never spends on what is already known;
 *   - candles take the first source that answers bars; a source that answers null (could not read) or none is passed;
 *   - budgets and holds are each source's own (the paid source checks its minute budget and its cooldown before every
 *     request), so the router itself never spends.
 */

export type SourceOrder = Partial<Record<Capability, readonly MarketSource[]>>;

export type QuoteOptions = {
  /** Told about each batch a source refused: its addresses and the error. A refused address may still be filled by a
   *  later source; the returned map is the answer. */
  onRefused?: OnRefused;
};

export type CandlesAnswer = { source: string; candles: Candle[] };

export type MarketRouter = {
  sourcesFor(capability: Capability): readonly MarketSource[];
  quote(chain: string, addresses: readonly string[], options?: QuoteOptions): Promise<Map<string, TokenQuote>>;
  /** The first source's bars with its id, or null when no source answered any. */
  candles(ref: TokenRef, interval: CandleInterval, ask: CandleAsk): Promise<CandlesAnswer | null>;
};

export type RouterOptions = {
  /** Where a source that broke its contract (threw) is reported. Default: `console.warn`. */
  log?: (line: string) => void;
};

const message = (error: unknown): string => redact(error instanceof Error ? error.message : String(error));

export function createRouter(order: SourceOrder, options: RouterOptions = {}): MarketRouter {
  const log = options.log ?? ((line: string) => console.warn(line));
  const sourcesFor = (capability: Capability): readonly MarketSource[] =>
    (order[capability] ?? []).filter((source) => source.can.has(capability));

  return {
    sourcesFor,

    async quote(chain, addresses, quoteOptions = {}) {
      const out = new Map<string, TokenQuote>();
      const have = new Set<string>();
      const wanted = [...new Set(addresses)];
      for (const [index, source] of sourcesFor("quote").entries()) {
        // The first source gets the caller's list exactly as given (its own batching is unchanged); a later one only
        // the addresses still absent.
        const ask = index === 0 ? [...addresses] : wanted.filter((address) => !have.has(addressKey(chain, address)));
        if (ask.length === 0) break;
        let answer: Map<string, TokenQuote>;
        try {
          answer = (await source.quote?.(chain, ask, quoteOptions.onRefused)) ?? new Map();
        } catch (error) {
          // The contract says a source never throws; one that does costs its own answer, never the others'.
          log(`[market-core] quote source ${source.id} threw: ${message(error)}`);
          quoteOptions.onRefused?.(ask, error);
          continue;
        }
        for (const [address, quote] of answer) {
          const key = addressKey(chain, address);
          if (index > 0 && have.has(key)) continue;
          have.add(key);
          out.set(address, quote);
        }
      }
      return out;
    },

    async candles(ref, interval, ask) {
      for (const source of sourcesFor("candles")) {
        let bars: Candle[] | null;
        try {
          bars = (await source.candles?.(ref, interval, ask)) ?? null;
        } catch (error) {
          log(`[market-core] candle source ${source.id} threw: ${message(error)}`);
          continue;
        }
        if (bars !== null && bars.length > 0) return { source: source.id, candles: bars };
      }
      return null;
    },
  };
}

/**
 * The order the config asks for. `base` holds your own sources per capability; the paid source joins a capability
 * only when the config is on and that capability's mode is not `off`: before your sources when `primary`, after them
 * when `fill`.
 */
export function planOrder(base: SourceOrder, paid: MarketSource | null, config: ResolvedConfig): SourceOrder {
  const order: SourceOrder = { ...base };
  if (paid === null || !config.on) return order;
  for (const capability of paid.can) {
    const mode: UseMode = config.uses[capability] ?? "off";
    if (mode === "off") continue;
    const rest = base[capability] ?? [];
    order[capability] = mode === "primary" ? [paid, ...rest] : [...rest, paid];
  }
  return order;
}
