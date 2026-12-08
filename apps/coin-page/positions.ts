/**
 * The traders board's arithmetic, kept apart so it is tested on its own (positions.test.ts).
 *
 * A position is what PNL's public traders feed read for one trader and one coin: the tokens held, their value and the
 * profit on the coin at `readAt`. CoinGecko's price at that moment is stored with it (`priceAtReadUsd`), so the move
 * since the read is measured on one price source: CoinGecko then against CoinGecko now.
 */

/** One trader row of the public feed, only the fields the board uses */
export type FeedRow = {
  source: string;
  rank: number | null;
  displayHandle: string | null;
  avatarUrl: string | null;
  holdingsAt: string | null;
  holdings: { contractAddress: string | null; status: string; valueUsd: number | null; pnlUsd: number | null; amountToken?: number | null; chain?: string | null }[] | null;
};

export type Picked = { handle: string; rank: number; board: "FOMO" | "PUMP"; avatarUrl: string | null; mint: string; tokens: number; valueUsd: number; pnlUsd: number; readAt: string };

const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const BOARDS: Record<string, "FOMO" | "PUMP"> = { fomo: "FOMO", pump: "PUMP" };

/**
 * One position per trader: the largest open Solana holding worth at least `minValueUsd`, in rank order, no coin taken
 * more than `perCoin` times, at most `max` positions. Rows without a handle, a rank, a read time or a token count are
 * skipped: a position the page cannot mark is not shown.
 */
export function pickPositions(
  rows: readonly FeedRow[],
  o: { exclude: readonly string[]; excludeMints?: readonly string[]; minValueUsd: number; perCoin: number; max: number },
): Picked[] {
  const out: Picked[] = [], perCoin = new Map<string, number>(), seen = new Set<string>();
  const exclude = new Set(o.exclude.map((h) => h.toLowerCase())), excludeMints = new Set(o.excludeMints ?? []);
  const ranked = rows.filter((r) => BOARDS[r.source] && r.rank != null && r.displayHandle && r.holdingsAt).sort((a, b) => a.rank! - b.rank!);
  for (const r of ranked) {
    const handle = r.displayHandle!, key = handle.toLowerCase();
    if (exclude.has(key) || seen.has(key)) continue;
    const open = (r.holdings ?? [])
      .filter((h) => h.status === "open" && h.contractAddress && SOLANA.test(h.contractAddress) && (h.chain ?? "sol") === "sol" && !excludeMints.has(h.contractAddress))
      .filter((h) => (h.valueUsd ?? 0) >= o.minValueUsd && h.pnlUsd != null && (h.amountToken ?? 0) > 0)
      .filter((h) => (perCoin.get(h.contractAddress!) ?? 0) < o.perCoin)
      .sort((a, b) => b.valueUsd! - a.valueUsd!);
    const h = open[0];
    if (!h) continue;
    seen.add(key);
    perCoin.set(h.contractAddress!, (perCoin.get(h.contractAddress!) ?? 0) + 1);
    out.push({ handle, rank: r.rank!, board: BOARDS[r.source]!, avatarUrl: r.avatarUrl, mint: h.contractAddress!, tokens: h.amountToken!, valueUsd: h.valueUsd!, pnlUsd: h.pnlUsd!, readAt: r.holdingsAt! });
    if (out.length >= o.max) break;
  }
  return out;
}

/** A stored position, as positions.json keeps it */
export type Position = {
  id: string; handle: string; rank: number; board: string; face: string | null; coin: string; mint: string;
  tokens: number; readAt: string; valueUsdAtRead: number; pnlUsdAtRead: number; priceAtReadUsd: number;
};

/**
 * A position marked to now. Its value now is the tokens held times CoinGecko's price now; the move since the read is
 * CoinGecko's price now over CoinGecko's price at the read. The profit on the coin now adds the change in value since the
 * read to PNL's figure at the read, which holds only while the trader still holds those tokens, and the page says so.
 */
export function markPosition(p: Position, priceNowUsd: number | null) {
  if (priceNowUsd == null || !(priceNowUsd > 0) || !(p.priceAtReadUsd > 0)) return { ...p, priceNowUsd: null, valueNowUsd: null, movePct: null, changeUsd: null, pnlNowUsd: null };
  const valueAtRead = p.tokens * p.priceAtReadUsd, valueNowUsd = p.tokens * priceNowUsd;
  const changeUsd = valueNowUsd - valueAtRead;
  return { ...p, priceNowUsd, valueNowUsd, movePct: (priceNowUsd / p.priceAtReadUsd - 1) * 100, changeUsd, pnlNowUsd: p.pnlUsdAtRead + changeUsd };
}
