import { describe, expect, it } from "vitest";
import type { TokenFacts } from "@pnl/market-core";
import { BLANK, factCells } from "./public/facts-view.js";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 10, 8, 0);
/** ETCHY as CoinGecko answered on 10 December: no authority stated, graduated 57 days back, 300 trades over 41 min */
const etchy: TokenFacts = {
  address: "GM8EysYT8NRSsoULdeYShbRsUdhoUoiB9EN4eW3YETCH",
  score: 46.2, holders: 3171, holdersBefore: 1364, holdersBeforeAt: NOW - 7 * DAY, top10Pct: 46.37, devPct: null,
  mintAuthority: null, freezeAuthority: null, graduatedAt: NOW - 57 * DAY - 3_600_000,
  trades: { count: 300, minutes: 41, buys: 160, sells: 140, buyUsd: 49_000, sellUsd: 51_000 }, asOf: NOW,
};
/** ETCHY's facts with some figures changed: the page reads market-core's TokenFacts as /api/facts serves them */
const cells = (over: Partial<TokenFacts>) => {
  const f: TokenFacts = { ...etchy, ...over };
  return factCells(f);
};

describe("factCells, the coin window's second row", () => {
  it("writes ETCHY's row as the live page shows it", () => {
    const c = factCells(etchy);
    expect(c.holders).toEqual({ text: "3,171", tone: "" });
    expect(c.holders7d).toEqual({ text: "+1,807 in 7d", tone: "up" });
    expect(c.top10).toEqual({ text: "46.4%", tone: "down" });
    expect(c.score).toEqual({ text: "46.2", tone: "" });
    expect([c.authLabel, c.auth.text, c.authNote]).toEqual(["GRADUATED", "57d ago", "off the curve"]);
    expect(c.flow).toEqual({ text: "49%", tone: "" });
    expect(c.flowNote).toBe("300 trades · 41m");
  });

  it("turns the top-10 share red only past 40 %", () => {
    expect(cells({ top10Pct: 40 }).top10.tone).toBe("");
    expect(cells({ top10Pct: 40.1 }).top10.tone).toBe("down");
  });

  it("writes a holder loss with a minus sign, red, over the days it spans", () => {
    const c = cells({ holders: 1000, holdersBefore: 1301, holdersBeforeAt: NOW - 6.6 * DAY });
    expect(c.holders7d).toEqual({ text: "−301 in 7d", tone: "down" });
  });

  it("gives the authority tile a fact CoinGecko states when it states no authority", () => {
    const today = cells({ graduatedAt: NOW - 3_600_000 });
    expect([today.authLabel, today.auth.text]).toEqual(["GRADUATED", "Today"]);
    const dev = cells({ graduatedAt: null, devPct: 12.34 });
    expect([dev.authLabel, dev.auth.text, dev.auth.tone, dev.authNote]).toEqual(["DEV HOLDS", "12.3%", "down", "of the supply"]);
    const nothing = cells({ graduatedAt: null, devPct: null });
    expect([nothing.authLabel, nothing.auth.text, nothing.authNote]).toEqual(["MINT · FREEZE", "—", "not reported"]);
  });

  it("names who can still change the coin, red when someone can", () => {
    const at = (m: TokenFacts["mintAuthority"], z: TokenFacts["freezeAuthority"]) => {
      const c = cells({ mintAuthority: m, freezeAuthority: z });
      return [c.auth.text, c.auth.tone, c.authNote];
    };
    expect(at("held", "held")).toEqual(["Both held", "down", "can mint and freeze"]);
    expect(at("held", "renounced")).toEqual(["Mint held", "down", "can add supply"]);
    expect(at("renounced", "held")).toEqual(["Freeze held", "down", "can freeze wallets"]);
    expect(at("renounced", "renounced")).toEqual(["Renounced", "up", "no mint, no freeze"]);
  });

  it("leans the buy share green from 55 %, red to 45 %, and counts hours past an hour", () => {
    const lean = (buyUsd: number, sellUsd: number, minutes = 41) => cells({ trades: { count: 300, minutes, buys: 1, sells: 1, buyUsd, sellUsd } });
    expect(lean(55, 45).flow).toEqual({ text: "55%", tone: "up" });
    expect(lean(45, 55).flow).toEqual({ text: "45%", tone: "down" });
    expect(lean(50, 50, 150).flowNote).toBe("300 trades · 2.5h");
  });

  it("shows a dash, never a guess, for each figure CoinGecko leaves out, and keeps every note's line", () => {
    const c = cells({ holders: null, holdersBefore: null, top10Pct: null, score: null, trades: null });
    expect([c.holders.text, c.top10.text, c.score.text, c.flow.text]).toEqual(["—", "—", "—", "—"]);
    expect(c.holders7d.text).toBe(BLANK);
    expect(c.flowNote).toBe(BLANK);
    expect(BLANK).toBe(String.fromCharCode(0xa0)); // a no-break space: an empty note keeps its line
    expect(cells({ trades: { count: 0, minutes: 0, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0 } }).flow.text).toBe("—");
  });

  it("scores green from 70 and red under 40", () => {
    expect(cells({ score: 70 }).score.tone).toBe("up");
    expect(cells({ score: 39.9 }).score.tone).toBe("down");
  });
});
