/**
 * The ticket's risk line, worked out from figures the page has already read: CoinGecko's quote for the coin (its pool
 * liquidity, market cap and 24 h change) and Jupiter's route quote for the size (its price impact). Nothing here is a
 * forecast; each figure says how large the trade is against the market it lands in.
 */

/** Past this price impact the ticket warns: the size moves the price against you by more than 2% */
export const IMPACT_WARN_PCT = 2;

export type Risk = {
  /** The size in dollars, at CoinGecko's SOL price */
  sizeUsd: number | null;
  /** The coin's pool liquidity as CoinGecko reports it */
  liquidityUsd: number | null;
  /** The size as a share of that liquidity */
  sizeOfPoolPct: number | null;
  /** How much worse this size's route rate is than a trade a twentieth of it, in percent (app.ts ticket) */
  impactPct: number;
  /** The impact is past IMPACT_WARN_PCT */
  impactHigh: boolean;
  /** CoinGecko's 24 h price change */
  change24hPct: number | null;
  /** Pool liquidity as a share of market cap: how much of the coin's value can actually be sold into */
  poolOfCapPct: number | null;
  /** When the figures were read, ms */
  readAt: number;
};

const finite = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);

export function riskOf(i: {
  sol: number;
  solUsd: number | null;
  impactPct: number;
  quote: { liquidityUsd: number | null; marketCapUsd: number | null; change24hPct: number | null } | null;
  readAt: number;
}): Risk {
  const sizeUsd = finite(i.solUsd) && i.solUsd > 0 ? i.sol * i.solUsd : null;
  const liq = finite(i.quote?.liquidityUsd) && i.quote.liquidityUsd > 0 ? i.quote.liquidityUsd : null;
  const cap = finite(i.quote?.marketCapUsd) && i.quote.marketCapUsd > 0 ? i.quote.marketCapUsd : null;
  const impactPct = finite(i.impactPct) ? Math.abs(i.impactPct) : 0;
  return {
    sizeUsd,
    liquidityUsd: liq,
    sizeOfPoolPct: sizeUsd !== null && liq !== null ? (sizeUsd / liq) * 100 : null,
    impactPct,
    impactHigh: impactPct > IMPACT_WARN_PCT,
    change24hPct: finite(i.quote?.change24hPct) ? i.quote.change24hPct : null,
    poolOfCapPct: liq !== null && cap !== null ? (liq / cap) * 100 : null,
    readAt: i.readAt,
  };
}
