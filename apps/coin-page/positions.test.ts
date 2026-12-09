import { describe, expect, it } from "vitest";
import { markPosition, pickPositions, type FeedRow, type Position } from "./positions.ts";

const MINT_A = "HcRLc9F6ZbNbBrTm5k9V3LdfhbJbYSDuN5LnaHTTpump";
const MINT_B = "GM8Eys3xRZTyfK4qgVqGxdVyWJJfYRCbqgyw9dnQpump";
const hold = (mint: string, valueUsd: number, extra: Partial<NonNullable<FeedRow["holdings"]>[number]> = {}) =>
  ({ contractAddress: mint, status: "open", valueUsd, pnlUsd: 100, amountToken: 1_000, chain: "sol", ...extra });
const row = (handle: string, rank: number, holdings: FeedRow["holdings"], source = "fomo"): FeedRow =>
  ({ source, rank, displayHandle: handle, avatarUrl: null, holdingsAt: "2026-12-08T19:19:16.788Z", holdings });

describe("pickPositions", () => {
  const o = { exclude: ["tvmx"], minValueUsd: 1_000, perCoin: 1, max: 8 };

  it("keeps each trader's largest open Solana holding, in rank order", () => {
    // a (rank 2) comes first and takes its larger holding, MINT_B; b's only holding is MINT_B too, already taken
    const out = pickPositions([row("b", 8, [hold(MINT_B, 5_000)]), row("a", 2, [hold(MINT_A, 2_000), hold(MINT_B, 9_000)])], o);
    expect(out.map((p) => [p.handle, p.mint])).toEqual([["a", MINT_B]]);
  });

  it("takes a coin only perCoin times, so the next trader's next holding is used", () => {
    const out = pickPositions([row("a", 2, [hold(MINT_A, 9_000)]), row("b", 3, [hold(MINT_A, 8_000), hold(MINT_B, 2_000)])], o);
    expect(out.map((p) => [p.handle, p.mint])).toEqual([["a", MINT_A], ["b", MINT_B]]);
  });

  it("skips excluded traders and coins, closed or small holdings, other boards, EVM addresses and missing token counts", () => {
    const rows = [
      row("TVMX", 1, [hold(MINT_A, 9_000)]),
      row("c", 2, [hold(MINT_A, 9_000)]),
      row("d", 3, [hold(MINT_B, 9_000, { status: "closed" }), hold(MINT_B, 500)]),
      row("e", 4, [hold(MINT_B, 9_000)], "elsewhere"),
      row("f", 5, [hold("0x57e1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 9_000), hold(MINT_B, 9_000, { amountToken: null })]),
    ];
    expect(pickPositions(rows, { ...o, excludeMints: [MINT_A] })).toEqual([]);
  });

  it("names the board and stops at max", () => {
    const out = pickPositions([row("a", 2, [hold(MINT_A, 9_000)], "pump"), row("b", 3, [hold(MINT_B, 9_000)])], { ...o, max: 1 });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ handle: "a", board: "PUMP", tokens: 1_000, valueUsd: 9_000, readAt: "2026-12-08T19:19:16.788Z" });
  });
});

describe("markPosition", () => {
  const p: Position = {
    id: "a-zcat", handle: "a", rank: 2, board: "FOMO", face: null, coin: "ZCAT", mint: MINT_A,
    tokens: 1_676_059, readAt: "2026-12-08T19:19:16.788Z", valueUsdAtRead: 27_861, pnlUsdAtRead: 5_000, priceAtReadUsd: 0.016,
  };

  it("values the tokens at CoinGecko's price now and measures the move against CoinGecko's price at the read", () => {
    const m = markPosition(p, 0.02);
    expect(m.valueNowUsd).toBeCloseTo(1_676_059 * 0.02, 6);
    expect(m.movePct).toBeCloseTo(25, 9);
    expect(m.changeUsd).toBeCloseTo(1_676_059 * 0.004, 6);
    expect(m.pnlNowUsd).toBeCloseTo(5_000 + 1_676_059 * 0.004, 6);
  });

  it("marks nothing when either price is missing or not positive", () => {
    for (const now of [null, 0, -1, Number.NaN]) expect(markPosition(p, now)).toMatchObject({ valueNowUsd: null, movePct: null, changeUsd: null });
    expect(markPosition({ ...p, priceAtReadUsd: 0 }, 0.02).movePct).toBeNull();
  });
});
