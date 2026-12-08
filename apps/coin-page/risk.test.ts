import { describe, expect, it } from "vitest";
import { IMPACT_WARN_PCT, riskOf } from "./risk.ts";

describe("riskOf", () => {
  const quote = { liquidityUsd: 400_000, marketCapUsd: 8_000_000, change24hPct: -12.5 };

  it("sizes the trade against the pool and the pool against the cap", () => {
    const r = riskOf({ sol: 5, solUsd: 200, impactPct: 0.8, quote, readAt: 1 });
    expect(r).toEqual({
      sizeUsd: 1_000, liquidityUsd: 400_000, sizeOfPoolPct: 0.25, impactPct: 0.8, impactHigh: false,
      change24hPct: -12.5, poolOfCapPct: 5, readAt: 1,
    });
  });

  it("warns past 2% impact, and reads a negative impact by its size", () => {
    expect(IMPACT_WARN_PCT).toBe(2);
    expect(riskOf({ sol: 1, solUsd: 200, impactPct: 2, quote, readAt: 0 }).impactHigh).toBe(false);
    expect(riskOf({ sol: 1, solUsd: 200, impactPct: 2.01, quote, readAt: 0 }).impactHigh).toBe(true);
    expect(riskOf({ sol: 1, solUsd: 200, impactPct: -3, quote, readAt: 0 })).toMatchObject({ impactPct: 3, impactHigh: true });
  });

  it("leaves a figure empty rather than inventing it when CoinGecko has no number", () => {
    const r = riskOf({ sol: 1, solUsd: null, impactPct: Number.NaN, quote: { liquidityUsd: 0, marketCapUsd: null, change24hPct: null }, readAt: 0 });
    expect(r).toMatchObject({ sizeUsd: null, liquidityUsd: null, sizeOfPoolPct: null, impactPct: 0, poolOfCapPct: null, change24hPct: null });
    expect(riskOf({ sol: 1, solUsd: 200, impactPct: 0, quote: null, readAt: 0 }).sizeOfPoolPct).toBeNull();
  });
});
