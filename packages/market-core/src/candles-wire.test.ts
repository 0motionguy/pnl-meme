import { describe, expect, it } from "vitest";
import { mintCandlesWire, MINT_CANDLE_BARS, MINT_CANDLE_WINDOW } from "./candles-wire.ts";
import type { CandleSeries } from "./types.ts";

/** The mint candle wire: a perps chart's window (96 closed five-minute buckets before the forming one), its states. */
const MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
const BAR = 5 * 60_000;
const NOW = Date.parse("2026-12-06T10:02:30.000Z");
const TO = Math.floor(NOW / BAR) * BAR;
const c = (t: number, close = 1) => ({ t, o: 1, h: 2, l: 0.5, c: close, v: null });

describe("mintCandlesWire", () => {
  it("keeps the closed bars inside the window, the forming bar as current, and says what is missing", () => {
    const read: CandleSeries = { status: "fresh", interval: "5m", priceKind: "dex", basis: "trade_ohlc", asOf: NOW - 30_000,
      candles: [c(TO - (MINT_CANDLE_BARS + 1) * BAR), c(TO - MINT_CANDLE_BARS * BAR), c(TO - BAR, 3), c(TO, 4)] };
    const wire = mintCandlesWire(MINT, read, NOW);
    expect(wire).toMatchObject({ market: MINT, interval: "5m", basis: "trade_ohlc", price_kind: "dex", status: "fresh",
      as_of: new Date(NOW).toISOString(), observed_at: new Date(NOW - 30_000).toISOString(), from: new Date(TO - MINT_CANDLE_BARS * BAR).toISOString(),
      to: new Date(TO).toISOString(), expected_bars: 96, missing_bars: 94 });
    expect(wire.bars.map((b) => b.close)).toEqual([1, 3]);
    expect(wire.bars[1]).toEqual({ start_at: new Date(TO - BAR).toISOString(), end_at: new Date(TO).toISOString(), open: 1, high: 2, low: 0.5, close: 3, volume: null, trades: null });
    expect(wire.current).toMatchObject({ start_at: new Date(TO).toISOString(), close: 4 });
    expect(JSON.stringify(wire)).not.toMatch(/source/);
  });

  it("answers unsupported for an interval the read does not hold, and an empty read as it came", () => {
    expect(mintCandlesWire(MINT, { status: "fresh", interval: "1h", priceKind: "dex", basis: "trade_ohlc", asOf: NOW, candles: [c(TO)] }, NOW)).toMatchObject({ status: "unsupported", bars: [], current: null, missing_bars: 96 });
    expect(mintCandlesWire(MINT, { status: "unavailable", interval: "5m", priceKind: "dex", basis: "trade_ohlc", asOf: null, candles: [] }, NOW)).toMatchObject({ status: "unavailable", observed_at: null, bars: [], current: null });
  });

  it("says when the bars are folded from sampled minute prices rather than a source's own bars", () => {
    const read: CandleSeries = { status: "fresh", interval: "5m", priceKind: "dex", basis: "minute_samples", asOf: NOW - 30_000, candles: [c(TO - BAR, 3)] };
    expect(mintCandlesWire(MINT, read, NOW)).toMatchObject({ basis: "minute_samples", status: "fresh", bars: [{ close: 3 }] });
  });

  it("serves one-minute bars in a four-hour window when asked, and refuses a read of another length", () => {
    const M = 60_000;
    const to = Math.floor(NOW / M) * M;
    const read: CandleSeries = { status: "fresh", interval: "1m", priceKind: "dex", basis: "trade_ohlc", asOf: NOW - 10_000,
      candles: [c(to - (MINT_CANDLE_WINDOW["1m"] + 1) * M), c(to - MINT_CANDLE_WINDOW["1m"] * M, 2), c(to - M, 3), c(to, 4)] };
    const wire = mintCandlesWire(MINT, read, NOW, "1m");
    expect(wire).toMatchObject({ interval: "1m", status: "fresh", expected_bars: 240, missing_bars: 238,
      from: new Date(to - 240 * M).toISOString(), to: new Date(to).toISOString() });
    expect(wire.bars.map((b) => b.close)).toEqual([2, 3]);
    expect(wire.bars[1]).toMatchObject({ start_at: new Date(to - M).toISOString(), end_at: new Date(to).toISOString() });
    expect(wire.current).toMatchObject({ close: 4 });
    // A five-minute read handed to the one-minute wire is not passed off as minutes.
    expect(mintCandlesWire(MINT, { ...read, interval: "5m" }, NOW, "1m")).toMatchObject({ interval: "1m", status: "unsupported", bars: [] });
  });

  it("is fresh while the newest closed bar is there, however long ago it was observed, and stale without it", () => {
    const base: CandleSeries = { status: "fresh", interval: "5m", priceKind: "dex", basis: "trade_ohlc", asOf: TO - 2 * 60_000, candles: [] };
    // Observed at 09:58, while the 09:55 bar was still forming: fresh, and observed_at says when.
    expect(mintCandlesWire(MINT, { ...base, candles: [c(TO - 2 * BAR), c(TO - BAR)] }, NOW)).toMatchObject({ status: "fresh", observed_at: new Date(TO - 2 * 60_000).toISOString() });
    // The newest closed bar is missing: the read says fresh, the chart does not.
    expect(mintCandlesWire(MINT, { ...base, candles: [c(TO - 2 * BAR), c(TO)] }, NOW)).toMatchObject({ status: "stale", current: { close: 1 } });
    expect(mintCandlesWire(MINT, { ...base, candles: [] }, NOW)).toMatchObject({ status: "stale", missing_bars: 96 });
    // The read's own state wins when it is not fresh.
    expect(mintCandlesWire(MINT, { ...base, status: "unavailable", candles: [c(TO - BAR)] }, NOW)).toMatchObject({ status: "unavailable" });
  });
});
