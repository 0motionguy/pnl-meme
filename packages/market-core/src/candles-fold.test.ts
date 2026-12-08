import { describe, expect, it } from "vitest";
import { foldCandles } from "./candles-fold.ts";
import type { Candle } from "./types.ts";

describe("foldCandles", () => {
  const M = 60_000;
  const T = Date.parse("2026-12-06T10:00:00.000Z");
  const m = (minute: number, o: number, h: number, l: number, c: number, v: number | null = 1): Candle => ({ t: T + minute * M, o, h, l, c, v });

  it("folds minute bars into five-minute bars: first open, extremes, last close, summed volume", () => {
    const bars = [m(0, 1, 2, 0.9, 1.5, 2), m(1, 1.5, 3, 1.4, 2.5, null), m(4, 2.5, 2.6, 0.5, 1, 3), m(5, 1, 1.2, 0.8, 1.1, null)];
    expect(foldCandles(bars, 5 * M, false)).toEqual([
      { t: T, o: 1, h: 3, l: 0.5, c: 1, v: 5 },
      { t: T + 5 * M, o: 1, h: 1.2, l: 0.8, c: 1.1, v: null },
    ]);
  });

  it("drops the oldest bucket when the answer was cut by its limit and does not reach the bucket's start", () => {
    const bars = [m(7, 1, 1, 1, 1), m(8, 2, 2, 2, 2), m(10, 3, 3, 3, 3)];
    expect(foldCandles(bars, 5 * M, false).map((bar) => bar.t)).toEqual([T + 10 * M]);
    // A whole answer (the source had nothing older) keeps it, and so does an answer that starts on the bucket's start.
    expect(foldCandles(bars, 5 * M, true).map((bar) => bar.t)).toEqual([T + 5 * M, T + 10 * M]);
    expect(foldCandles([m(5, 1, 1, 1, 1), m(6, 1, 1, 1, 1)], 5 * M, false).map((bar) => bar.t)).toEqual([T + 5 * M]);
  });

  it("sorts what it is given and answers nothing for nothing", () => {
    expect(foldCandles([m(6, 2, 2, 2, 2), m(5, 1, 1, 1, 1)], 5 * M, true)).toEqual([{ t: T + 5 * M, o: 1, h: 2, l: 1, c: 2, v: 2 }]);
    expect(foldCandles([], 5 * M, true)).toEqual([]);
    expect(foldCandles([m(5, 1, 1, 1, 1)], 0, true)).toEqual([]);
  });
});
