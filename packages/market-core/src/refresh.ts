import { foldCandles } from "./candles-fold.ts";
import type { MarketRouter } from "./router.ts";
import { addressKey, INTERVAL_MS, type Candle, type CandleInterval, type TokenRef } from "./types.ts";

/**
 * Keeping a candle store fresh on a budget.
 *
 * The write side of a chart: once a minute (or on any schedule) pick the coins due, ask the router for their bars, and
 * hand each answer to your store. The store is yours (`write`); this module decides which coins, how many bars, and what
 * to do with a coin no source can answer.
 *
 *   - which: coins never written (in demand order) and coins whose newest write is older than {@link REFRESH_AFTER_MS}
 *     (oldest first), taken in turn, at most `perPass`;
 *   - how many: a coin never written asks {@link FIRST_WRITE_BARS}; a held one, the bars since its last write and two
 *     more, so the bars that were still forming are written whole;
 *   - a coin no source answered rests {@link SHED_REST_MS}, so it cannot hold the head of every pass;
 *   - no coin is started past the pass's deadline.
 */

/** Bars a coin's first write asks: the most one request answers (about 16 hours of minutes when every minute trades). */
export const FIRST_WRITE_BARS = 1_000;
/** A coin held is asked again once its newest write is this old. */
export const REFRESH_AFTER_MS = 5 * 60_000;
/** A coin no source answered rests this long before it is asked again. */
export const SHED_REST_MS = 15 * 60_000;
/** The most resting coins one process remembers (the oldest rest is dropped first). */
export const SHED_REST_MAX = 2_000;

/**
 * Your store's write: the bars of one coin at one interval, with the id of the source that answered them (for your
 * operators; never print it on a wire answer). Answers how many bars it wrote.
 */
export type CandleSink = (ref: TokenRef, interval: CandleInterval, candles: readonly Candle[], source: string, now: Date) => Promise<number>;

export type CandleRefresh = { asked: number; written: number; bars: number; shed: number; failed: number };

/**
 * PURE: the coins due, in order: never-written coins (in demand order) and coins whose newest write is older than
 * {@link REFRESH_AFTER_MS} (oldest first), taken in turn. A coin still resting is passed over. At most `perPass`.
 * `ages` and `rest` are keyed by `addressKey(chain, address)`.
 */
export function dueCoins(
  demand: readonly string[],
  ages: ReadonlyMap<string, number>,
  now: number,
  perPass: number,
  rest: ReadonlyMap<string, number> = new Map(),
  chain = "sol",
): string[] {
  const fresh: string[] = [];
  const stale: { address: string; at: number }[] = [];
  const seen = new Set<string>();
  for (const address of demand) {
    const key = addressKey(chain, address);
    if (seen.has(key)) continue;
    seen.add(key);
    if ((rest.get(key) ?? 0) > now) continue;
    const at = ages.get(key);
    if (at === undefined) fresh.push(address);
    else if (now - at >= REFRESH_AFTER_MS) stale.push({ address, at });
  }
  stale.sort((a, b) => a.at - b.at);
  // Taken in turn, a never-written coin then the oldest stale one: new mints arrive faster than a pass writes, so a
  // queue that always served them first would never refresh a coin it holds.
  const out: string[] = [];
  for (let i = 0; i < Math.max(fresh.length, stale.length); i++) {
    if (i < fresh.length) out.push(fresh[i]!);
    if (i < stale.length) out.push(stale[i]!.address);
  }
  return out.slice(0, Math.max(0, Math.trunc(perPass)));
}

export type RefreshOptions = {
  /** Your store's write. */
  write: CandleSink;
  /** Each coin's newest write (ms), keyed by `addressKey`. A coin not here was never written. */
  ages?: ReadonlyMap<string, number>;
  /** No coin is started at or after this time (ms, on `clock`). */
  deadline?: number;
  clock?: () => number;
  /** Resting coins (key → when the rest ends); a coin no source answered is added, a written coin removed. */
  rest?: Map<string, number>;
  /** A longer interval folded from the same answer and written beside it: one request, two intervals. */
  fold?: CandleInterval;
};

/**
 * Write the bars of `refs` through `router`, one coin after another. A source that answers nothing sheds the coin and
 * rests it; a write that fails costs that coin only; no coin is started past the deadline.
 */
export async function refreshCandles(
  refs: readonly TokenRef[],
  interval: CandleInterval,
  now: Date,
  router: Pick<MarketRouter, "candles">,
  options: RefreshOptions,
): Promise<CandleRefresh> {
  const clock = options.clock ?? Date.now;
  const report: CandleRefresh = { asked: 0, written: 0, bars: 0, shed: 0, failed: 0 };
  for (const ref of refs) {
    if (options.deadline !== undefined && clock() >= options.deadline) break;
    const key = addressKey(ref.chain, ref.address);
    const last = options.ages?.get(key);
    // A held coin asks back to the start of the bucket its last write was in (the folded bucket's when folding), and two
    // bars more, so the bars that were still forming are written whole.
    const foldMs = options.fold === undefined ? INTERVAL_MS[interval] : INTERVAL_MS[options.fold];
    const from = last === undefined ? 0 : Math.floor(last / foldMs) * foldMs;
    const limit = last === undefined ? FIRST_WRITE_BARS : Math.min(FIRST_WRITE_BARS, Math.ceil(Math.max(0, now.getTime() - from) / INTERVAL_MS[interval]) + 2);
    report.asked++;
    const got = await withinDeadline(router.candles(ref, interval, { limit }), options.deadline === undefined ? undefined : options.deadline - clock());
    if (got === LATE) {
      // Past the deadline: the coin is not rested (no source refused it), it is asked again next pass.
      report.shed++;
      break;
    }
    if (got === null) {
      report.shed++;
      if (options.rest) restCoin(options.rest, key, now.getTime() + SHED_REST_MS);
      continue;
    }
    try {
      let written = await options.write(ref, interval, got.candles, got.source, now);
      if (options.fold !== undefined && written > 0) {
        // Only a first write can be whole: a held coin's oldest bucket was written whole by an earlier pass, and an
        // answer short of its limit can be short because the source dropped a bad row, not because nothing older exists.
        const folded = foldCandles(got.candles, INTERVAL_MS[options.fold], last === undefined && got.candles.length < limit);
        written += await options.write(ref, options.fold, folded, got.source, now);
      }
      report.bars += written;
      if (written > 0) {
        report.written++;
        options.rest?.delete(key);
      }
    } catch {
      report.failed++;
    }
  }
  return report;
}

const LATE = Symbol("late");
/** `read`, or {@link LATE} once `remainingMs` has passed (never when it is undefined). The read's own timeout still ends it. */
async function withinDeadline<T>(read: Promise<T>, remainingMs: number | undefined): Promise<T | typeof LATE> {
  if (remainingMs === undefined) return read;
  if (remainingMs <= 0) return LATE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>((resolve) => { timer = setTimeout(() => resolve(LATE), remainingMs); });
  try {
    return await Promise.race([read, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Rest one coin until `until`, dropping the oldest rest past {@link SHED_REST_MAX} (a Map keeps insertion order). */
function restCoin(rest: Map<string, number>, key: string, until: number): void {
  rest.delete(key);
  rest.set(key, until);
  while (rest.size > SHED_REST_MAX) {
    const oldest = rest.keys().next().value;
    if (oldest === undefined) break;
    rest.delete(oldest);
  }
}
