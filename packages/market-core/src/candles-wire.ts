import type { CandleBasis, CandleStatus, CandleSeries } from "./types.ts";

/**
 * A mint's bars on the wire, in the shape a perpetuals chart answers: the closed buckets of a fixed window before the
 * current one, then the forming bar as `current`, with the same four states and the same field names. Two honest
 * differences from a perp venue's candles:
 *   - the prices are numbers (a pool's price can be 1e-9; a venue's decimal strings have no such range), and `trades`
 *     is null (pool bars carry no trade count);
 *   - there is no `source`: the kind of price is `price_kind: "dex"`, never a provider's name;
 *   - `basis` says how the bars were made: `trade_ohlc` from a source's own bars, `minute_samples` folded from sampled
 *     prices (one a minute, never full OHLCV).
 * Pure: it maps a read and asks nothing.
 */

/** The bar lengths the wire serves: five minutes (a perps chart's) and one minute (where meme charts open). */
export type MintCandleInterval = "1m" | "5m";
export const MINT_CANDLE_INTERVALS: readonly MintCandleInterval[] = ["5m", "1m"];
const BAR_MS: Readonly<Record<MintCandleInterval, number>> = { "1m": 60_000, "5m": 5 * 60_000 };
/** The closed bars a window holds: 96 five-minute bars (8 hours), 240 one-minute bars (4 hours). */
export const MINT_CANDLE_WINDOW: Readonly<Record<MintCandleInterval, number>> = { "1m": 240, "5m": 96 };
/** The five-minute window. */
export const MINT_CANDLE_BARS = MINT_CANDLE_WINDOW["5m"];

export type MintCandle = { start_at: string; end_at: string; open: number; high: number; low: number; close: number; volume: number | null; trades: null };

export type MintCandles = {
  market: string; interval: MintCandleInterval; basis: CandleBasis; price_kind: "dex"; as_of: string; observed_at: string | null;
  status: CandleStatus; expected_bars: number; missing_bars: number;
  from: string; to: string; bars: MintCandle[]; current: MintCandle | null;
};

const iso = (ms: number) => new Date(ms).toISOString();

/** The wire of one mint's read of `interval` bars, as of `now`. A read of another interval is `unsupported`. */
export function mintCandlesWire(mint: string, read: CandleSeries, now: number, interval: MintCandleInterval = "5m"): MintCandles {
  const barMs = BAR_MS[interval];
  const window = MINT_CANDLE_WINDOW[interval];
  const to = Math.floor(now / barMs) * barMs;
  const from = to - window * barMs;
  const bar = (c: CandleSeries["candles"][number]): MintCandle =>
    ({ start_at: iso(c.t), end_at: iso(c.t + barMs), open: c.o, high: c.h, low: c.l, close: c.c, volume: c.v, trades: null });
  const usable = read.interval === interval ? read.candles : [];
  const bars = usable.filter((c) => c.t >= from && c.t < to).map(bar);
  const forming = usable.find((c) => c.t === to);
  // Fresh only when the window's newest closed bar is there, as a perps chart means it. When the bars were observed is
  // `observed_at`: a rule on the observation time alone would call a quiet coin's one-minute read fresh with no bar in
  // the last minute, or a busy coin's stale between two refreshes.
  const newestClosed = bars.length > 0 && Date.parse(bars[bars.length - 1]!.start_at) === to - barMs;
  return {
    market: mint, interval, basis: read.basis, price_kind: "dex", as_of: iso(now),
    observed_at: read.asOf === null ? null : iso(read.asOf),
    status: read.interval !== interval ? "unsupported" : read.status === "fresh" && !newestClosed ? "stale" : read.status,
    expected_bars: window, missing_bars: window - bars.length,
    from: iso(from), to: iso(to), bars, current: forming === undefined ? null : bar(forming),
  };
}
