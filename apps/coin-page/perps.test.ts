import { describe, expect, it } from "vitest";
import { pickPerps, type PerpsRow } from "./perps.ts";

const W = "0xf517639a8872e756ac98d3c65507d2ebc25cc032";
/** A row as the perps board's feed sends it */
const row = (rank: number, handle: string, extra: Partial<PerpsRow> = {}): PerpsRow => ({
  rank, handle, xUsername: handle, avatarUrl: `https://img.example/${handle}.webp`,
  pnl: { "24H": 10, "7D": 1186489.93, "30D": 30 }, pnlAt: "2026-12-15T09:35:58.751Z",
  holdings: [{ tok: "BTC L" }, { tok: "xyz:GOOGL S" }, { tok: "ETH S" }],
  perps: { ruler: "Hyperliquid", passport: `/passport/perps:${W}` }, ...extra,
});

describe("pickPerps", () => {
  it("keeps a whole row: rank, handle, 7D profit and its read time, venue, passport, the first open position", () => {
    expect(pickPerps([row(1, "NMTD8")], 5)).toEqual([{
      rank: 1, handle: "NMTD8", face: "https://img.example/NMTD8.webp", venue: "Hyperliquid", pnl7dUsd: 1186489.93,
      pnlAt: "2026-12-15T09:35:58.751Z", profile: `https://pnl.meme/passport/perps:${W}`, position: { coin: "BTC", side: "LONG" },
    }]);
    // a HIP-3 market loses its dex prefix
    expect(pickPerps([row(1, "a", { holdings: [{ tok: "xyz:GOOGL S" }] })], 1)[0]?.position).toEqual({ coin: "GOOGL", side: "SHORT" });
  });

  it("skips a row missing a figure, never fills one in, and keeps rank order up to max", () => {
    const rows = [
      row(4, "d"), row(2, "b"),
      row(3, "no_pnl", { pnl: { "7D": null } }),
      row(5, "no_time", { pnlAt: "yesterday" }),
      row(6, "bad<handle"),
      row(7, "no_passport", { perps: { ruler: "Hyperliquid", passport: "https://evil.example/x" } }),
      row(0, "rank_zero"),
      row(1, "a"),
    ];
    expect(pickPerps(rows, 3).map((t) => t.handle)).toEqual(["a", "b", "d"]);
  });

  it("drops a picture not served over https and a side it cannot read; no open position is null", () => {
    const [t] = pickPerps([row(1, "a", { avatarUrl: "http://img.example/a.jpg", holdings: [{ tok: "<b>" }, { tok: "SOL S" }] })], 1);
    expect(t?.face).toBeNull();
    expect(t?.position).toEqual({ coin: "SOL", side: "SHORT" });
    expect(pickPerps([row(1, "a", { holdings: null })], 1)[0]?.position).toBeNull();
  });
});
