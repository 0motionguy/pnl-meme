import { describe, expect, it, vi } from "vitest";
import { dueCoins, FIRST_WRITE_BARS, refreshCandles, REFRESH_AFTER_MS, SHED_REST_MS, type CandleSink } from "./refresh.ts";
import type { Candle } from "./types.ts";

/** Keeping a store fresh: which coins are due, how many bars each asks, what a coin no source answers costs. */

const NOW = new Date("2026-12-06T10:00:30.000Z");
const A = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
const B = "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump";
const C = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const D = "So11111111111111111111111111111111111111112";
const bar = (t: number): Candle => ({ t, o: 1, h: 2, l: 0.5, c: 1.5, v: 1 });

function recordingSink() {
  const writes: { address: string; interval: string; source: string; bars: number }[] = [];
  const write: CandleSink = vi.fn(async (ref, interval, candles, source) => {
    writes.push({ address: ref.address, interval, source, bars: candles.length });
    return candles.length;
  });
  return { writes, write };
}

describe("dueCoins", () => {
  it("takes never-written coins (demand order) and stale ones (oldest first) in turn, and drops the recent and repeats", () => {
    const now = NOW.getTime();
    const ages = new Map([[A, now - REFRESH_AFTER_MS + 1], [B, now - REFRESH_AFTER_MS], [C, now - 3 * REFRESH_AFTER_MS]]);
    expect(dueCoins([A, B, C, D, D], ages, now, 10)).toEqual([D, C, B]);
    expect(dueCoins([A, B, C, D], ages, now, 2)).toEqual([D, C]);
    expect(dueCoins([D], ages, now, 0)).toEqual([]);
  });

  it("still refreshes a held coin while new coins keep arriving faster than a pass writes", () => {
    const now = NOW.getTime();
    const fresh = Array.from({ length: 50 }, (_, i) => `NEW${i}`);
    const ages = new Map([[A, now - 60 * 60_000]]);
    expect(dueCoins([...fresh, A], ages, now, 2)).toEqual(["NEW0", A]);
  });

  it("passes over a coin still resting, and takes it back once the rest ends", () => {
    const now = NOW.getTime();
    const rest = new Map([[A, now + 1], [B, now]]);
    expect(dueCoins([A, B, C], new Map(), now, 10, rest)).toEqual([B, C]);
  });
});

describe("refreshCandles", () => {
  it("asks a never-written coin a full first read, and a held one back to its last bucket plus two bars, folding beside", async () => {
    const { writes, write } = recordingSink();
    const asks: { address: string; limit: number }[] = [];
    const router = {
      candles: vi.fn(async (ref: { address: string }, _interval: string, ask: { limit: number }) => {
        asks.push({ address: ref.address, limit: ask.limit });
        return { source: "coingecko", candles: [bar(NOW.getTime() - 600_000), bar(NOW.getTime() - 300_000)] };
      }),
    };
    // B was last written at 09:50:30: it asks back to the start of that five-minute bucket (09:50) and two bars more,
    // 11 minutes to 10:00:30 rounded up, plus 2.
    const ages = new Map([[B, NOW.getTime() - 10 * 60_000]]);
    const report = await refreshCandles([{ chain: "sol", address: C }, { chain: "sol", address: B }], "1m", NOW, router, { write, ages, fold: "5m" });
    expect(asks).toEqual([{ address: C, limit: FIRST_WRITE_BARS }, { address: B, limit: 13 }]);
    expect(writes).toEqual([
      { address: C, interval: "1m", source: "coingecko", bars: 2 },
      { address: C, interval: "5m", source: "coingecko", bars: 2 },
      // B is held: its answer's oldest bucket (09:50, first bar 09:50:30) was written whole by an earlier pass and is
      // not folded again from a part of its minutes.
      { address: B, interval: "1m", source: "coingecko", bars: 2 },
      { address: B, interval: "5m", source: "coingecko", bars: 1 },
    ]);
    expect(report).toEqual({ asked: 2, written: 2, bars: 7, shed: 0, failed: 0 });
  });

  it("rests a coin no source answered, and forgets the rest once it is written", async () => {
    const { write } = recordingSink();
    const rest = new Map<string, number>();
    const router = { candles: vi.fn(async (ref: { address: string }) => (ref.address === A ? null : { source: "coingecko", candles: [bar(NOW.getTime() - 300_000)] })) };
    rest.set(B, NOW.getTime() + 1);
    const report = await refreshCandles([{ chain: "sol", address: A }, { chain: "sol", address: B }], "5m", NOW, router, { write, rest });
    expect([...rest.entries()]).toEqual([[A, NOW.getTime() + SHED_REST_MS]]);
    expect(report).toMatchObject({ asked: 2, written: 1, shed: 1 });
  });

  it("counts a failed write against that coin only", async () => {
    let first = true;
    const write: CandleSink = async (_ref, _interval, candles) => {
      if (first) { first = false; throw new Error("store down"); }
      return candles.length;
    };
    const router = { candles: vi.fn(async () => ({ source: "coingecko", candles: [bar(NOW.getTime() - 300_000)] })) };
    const report = await refreshCandles([{ chain: "sol", address: A }, { chain: "sol", address: B }], "5m", NOW, router, { write });
    expect(report).toEqual({ asked: 2, written: 1, bars: 1, shed: 0, failed: 1 });
  });

  it("starts no coin past the deadline, and does not rest a coin that was only late", async () => {
    vi.useFakeTimers({ now: NOW });
    try {
      const { write } = recordingSink();
      const rest = new Map<string, number>();
      const router = { candles: vi.fn(() => new Promise<null>(() => undefined)) };
      const pending = refreshCandles([{ chain: "sol", address: A }, { chain: "sol", address: B }], "5m", NOW, router, {
        write, rest, deadline: NOW.getTime() + 1_000, clock: () => Date.now(),
      });
      await vi.advanceTimersByTimeAsync(1_001);
      expect(await pending).toEqual({ asked: 1, written: 0, bars: 0, shed: 1, failed: 0 });
      expect(router.candles).toHaveBeenCalledTimes(1);
      expect(rest.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
