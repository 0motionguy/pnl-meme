import type { Candle } from "./types.ts";

/**
 * PURE: `bars` folded into buckets of `intoMs`, oldest first. A bucket: open the oldest bar's open, high and low the
 * extremes, close the newest bar's close, volume the sum of the bars that state one (null when none does).
 *
 * Sources skip a minute with no trade, so a bucket is whole once the answer reaches its start. The oldest bucket is
 * dropped when the answer was cut by its limit (`whole` false) and its first bar is not at the bucket's start, because
 * the minutes before it were not asked. A whole answer (fewer bars than asked: the source has nothing older) keeps it.
 *
 * This is how one request writes two intervals: ask one-minute bars, fold five-minute bars from the same answer.
 */
export function foldCandles(bars: readonly Candle[], intoMs: number, whole: boolean): Candle[] {
  const sorted = bars.filter((bar) => Number.isFinite(bar.t)).sort((a, b) => a.t - b.t);
  if (sorted.length === 0 || !(intoMs > 0)) return [];
  const bucketOf = (t: number) => Math.floor(t / intoMs) * intoMs;
  const oldest = bucketOf(sorted[0]!.t);
  const dropOldest = !whole && sorted[0]!.t !== oldest;
  const out = new Map<number, Candle>();
  for (const bar of sorted) {
    const t = bucketOf(bar.t);
    if (dropOldest && t === oldest) continue;
    const held = out.get(t);
    out.set(t, held === undefined
      ? { t, o: bar.o, h: bar.h, l: bar.l, c: bar.c, v: bar.v }
      : { t, o: held.o, h: Math.max(held.h, bar.h), l: Math.min(held.l, bar.l), c: bar.c, v: held.v === null && bar.v === null ? null : (held.v ?? 0) + (bar.v ?? 0) });
  }
  return [...out.values()];
}
