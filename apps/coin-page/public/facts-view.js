// The words of the coin window's second row (HOLDERS, TOP 10 HOLD, GT SCORE, the authority tile, BUY $ SHARE), from
// CoinGecko's facts for the coin (/api/facts). Pure, so the page (index.html) and its tests (facts-view.test.ts) share
// them. A tone is the cell's class: "up" (green), "down" (red) or "" (plain).

/**
 * @typedef {"" | "up" | "down"} Tone
 * @typedef {{ text: string, tone: Tone }} Cell
 * @typedef {{
 *   holders: number | null, holdersBefore: number | null, holdersBeforeAt: number | null, asOf: number,
 *   top10Pct: number | null, score: number | null,
 *   mintAuthority: "held" | "renounced" | null, freezeAuthority: "held" | "renounced" | null,
 *   graduatedAt: number | null, devPct: number | null,
 *   trades: { count: number, minutes: number, buyUsd: number, sellUsd: number } | null,
 * }} Facts
 * @typedef {{
 *   holders: Cell, holders7d: Cell, top10: Cell, score: Cell,
 *   authLabel: string, auth: Cell, authNote: string, flow: Cell, flowNote: string,
 * }} FactCells
 */

const DAY = 86_400_000;
/** A no-break space keeps an empty note's line, so every tile in the row is as tall as the others */
export const BLANK = " ";

/** @param {number} v */
const n = (v) => v.toLocaleString("en-US");
/** @param {string} text @param {Tone} [tone] @returns {Cell} */
const cell = (text, tone = "") => ({ text, tone });

/** @param {Facts} f @returns {FactCells} */
export function factCells(f) {
  /** @type {Cell} */
  let holders7d = cell(BLANK);
  if (f.holders != null && f.holdersBefore != null && f.holdersBeforeAt != null) {
    const d = f.holders - f.holdersBefore, days = Math.max(1, Math.round((f.asOf - f.holdersBeforeAt) / DAY));
    holders7d = cell(`${d >= 0 ? "+" : "−"}${n(Math.abs(d))} in ${days}d`, d > 0 ? "up" : d < 0 ? "down" : "");
  }
  // over 40 % in ten wallets, a memecoin's price can move on their selling alone: the share turns red
  const top10 = f.top10Pct == null ? cell("—") : cell(f.top10Pct.toFixed(1) + "%", f.top10Pct > 40 ? "down" : "");
  const score = f.score == null ? cell("—") : cell(f.score.toFixed(1), f.score >= 70 ? "up" : f.score < 40 ? "down" : "");

  // The note fits one line of a fifth of the row (about 20 characters). When CoinGecko states neither authority, the
  // tile shows a fact it does state: when the coin left its launchpad's curve, else how much its developer holds.
  const m = f.mintAuthority, z = f.freezeAuthority;
  let authLabel = "MINT · FREEZE", auth = cell("—"), authNote = "not reported";
  if (m === null && z === null && f.graduatedAt != null) {
    const days = Math.max(0, Math.floor((f.asOf - f.graduatedAt) / DAY));
    authLabel = "GRADUATED"; auth = cell(days === 0 ? "Today" : `${days}d ago`); authNote = "off the curve";
  } else if (m === null && z === null && f.devPct != null) {
    authLabel = "DEV HOLDS"; auth = cell(f.devPct.toFixed(1) + "%", f.devPct > 10 ? "down" : ""); authNote = "of the supply";
  } else if (m === "held" && z === "held") { auth = cell("Both held", "down"); authNote = "can mint and freeze"; }
  else if (m === "held") { auth = cell("Mint held", "down"); authNote = "can add supply"; }
  else if (z === "held") { auth = cell("Freeze held", "down"); authNote = "can freeze wallets"; }
  else if (m === "renounced" && z === "renounced") { auth = cell("Renounced", "up"); authNote = "no mint, no freeze"; }

  // the share of the dollar volume that was buying, over the latest trades CoinGecko lists
  let flow = cell("—"), flowNote = BLANK;
  const t = f.trades;
  if (t && t.buyUsd + t.sellUsd > 0) {
    const share = (t.buyUsd / (t.buyUsd + t.sellUsd)) * 100;
    flow = cell(share.toFixed(0) + "%", share >= 55 ? "up" : share <= 45 ? "down" : "");
    flowNote = `${t.count} trades · ${t.minutes < 60 ? t.minutes + "m" : (t.minutes / 60).toFixed(1) + "h"}`;
  }
  return {
    holders: f.holders == null ? cell("—") : cell(n(f.holders)), holders7d, top10, score,
    authLabel, auth, authNote, flow, flowNote,
  };
}
