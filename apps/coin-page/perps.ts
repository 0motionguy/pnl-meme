/**
 * The perps traders card: the top of PNL's perps leaderboard (https://pnl.meme/traders?source=perps), read from the
 * public feed that page draws from. The figures are Hyperliquid accounts as PNL reads them: the trader's rank on the
 * board, their profit over the board's window and when PNL read it, and the side of their largest open positions.
 * CoinGecko has no part in these figures; the card says so.
 */
export const PERPS_FEED = "https://pnl.meme/api/v2/traders?tab=perps&window=7d";
export const PERPS_BOARD = "https://pnl.meme/traders?source=perps";

/** One row of the feed, only the fields the card reads */
export type PerpsRow = {
  rank?: unknown; handle?: unknown; xUsername?: unknown; avatarUrl?: unknown; pnl?: Record<string, unknown> | null; pnlAt?: unknown;
  holdings?: { tok?: unknown }[] | null; perps?: { ruler?: unknown; passport?: unknown } | null;
};

export type PerpsTrader = {
  rank: number; handle: string; face: string | null; venue: string; pnl7dUsd: number; pnlAt: string; profile: string;
  /** the first open position the board lists for them: "BTC" and LONG or SHORT; null when it lists none */
  position: { coin: string; side: "LONG" | "SHORT" } | null;
};

const HANDLE = /^[A-Za-z0-9_]{1,30}$/;
const PASSPORT = /^\/passport\/perps:0x[0-9a-fA-F]{40}$/;
/** "BTC L", "xyz:GOOGL S" (a HIP-3 market: its dex prefix goes) */
const TOK = /^(?:[a-z0-9]{1,12}:)?([A-Za-z0-9]{1,16}) ([LS])$/;
const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");

/**
 * The first `max` ranked rows the card can show whole: a rank, a handle, a finite 7-day profit with its read time, a
 * venue and a passport on pnl.meme. A row missing any of them is skipped, never filled in. A picture is kept only when
 * it is served over https.
 */
export function pickPerps(rows: readonly PerpsRow[], max: number): PerpsTrader[] {
  const out: PerpsTrader[] = [];
  for (const r of rows) {
    const rank = r.rank, handle = text(r.xUsername) || text(r.handle), pnl = r.pnl?.["7D"], pnlAt = text(r.pnlAt);
    const venue = text(r.perps?.ruler), passport = text(r.perps?.passport), face = text(r.avatarUrl);
    if (!Number.isInteger(rank) || (rank as number) < 1 || !HANDLE.test(handle)) continue;
    if (typeof pnl !== "number" || !Number.isFinite(pnl) || !Number.isFinite(Date.parse(pnlAt))) continue;
    if (!venue || venue.length > 24 || !PASSPORT.test(passport)) continue;
    const m = (r.holdings ?? []).map((h) => TOK.exec(text(h.tok))).find((x) => x !== null);
    out.push({
      rank: rank as number, handle, face: face.startsWith("https://") ? face : null, venue, pnl7dUsd: pnl,
      pnlAt: new Date(pnlAt).toISOString(), profile: `https://pnl.meme${passport}`,
      position: m ? { coin: m[1]!, side: m[2] === "S" ? "SHORT" : "LONG" } : null,
    });
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, max);
}
