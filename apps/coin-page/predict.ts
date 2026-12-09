/**
 * The Predict card: one real trader head-to-head from PNL Predict's public market list
 * (https://pnl.meme/api/v2/predict/markets), linked to that market's own page on pnl.meme.
 *
 * Today's markets run on Solana Devnet (their slugs end in `-demo`), so the card says it is a test market.
 */
export const PREDICT_FEED = "https://pnl.meme/api/v2/predict/markets";

export type PredictMarket = {
  slug?: unknown; category?: unknown; question?: unknown; closesAt?: unknown;
  subjects?: { kind?: unknown; name?: unknown; handle?: unknown; face?: unknown }[] | null;
};

export type Match = {
  slug: string; question: string; closesAt: string; url: string; devnet: boolean;
  sides: { handle: string; name: string; face: string }[];
};

const SLUG = /^[a-z0-9-]{3,120}$/;
/** the venues a question may measure on: the ones this page names and links (Hyperliquid, Pump.fun, FOMO and PNL's own boards) */
const VENUE = /\b(?:Hyperliquid|PNL|Pump\.fun|FOMO)\b/;
/** the platform or clan a side's name carries in brackets at its end: "0xumbreon (Pump.fun)" */
const TAG = /\(([^()]+)\)\s*$/;
const text = (x: unknown) => (typeof x === "string" ? x.trim() : "");

/**
 * The trader head-to-head that closes soonest and is still open: exactly two subjects, both traders, both named, each
 * with a picture served over https. Head-to-heads are filed under several categories (trader_vs, platforms,
 * clan_wars), so the shape decides, not the category. A trader against BTC or a field market is not a head-to-head,
 * and neither are two traders who wear the same tag (the platform or clan in brackets after the name, as in
 * "0xumbreon (Pump.fun) or 0xiamfake (Pump.fun)"): a match of platforms or clans with one on both sides reads as a slip.
 */
export function pickMatch(markets: readonly PredictMarket[], now: number): Match | null {
  const out: Match[] = [];
  for (const m of markets) {
    const slug = text(m.slug), question = text(m.question), closesAt = text(m.closesAt);
    if (!SLUG.test(slug) || !question || question.length > 240 || !VENUE.test(question)) continue;
    const close = Date.parse(closesAt);
    if (!Number.isFinite(close) || close <= now) continue;
    const subjects = m.subjects ?? [];
    if (subjects.length !== 2 || subjects.some((s) => s.kind !== "trader")) continue;
    const sides = subjects.map((s) => ({ handle: text(s.handle), name: text(s.name), face: text(s.face) }));
    if (sides.some((s) => !s.handle || !s.face.startsWith("https://"))) continue;
    const tags = sides.map((s) => TAG.exec(s.name)?.[1]?.trim().toLowerCase() ?? "");
    if (tags[0] && tags[0] === tags[1]) continue;
    out.push({
      slug, question, closesAt: new Date(close).toISOString(), url: `https://pnl.meme/predict/${slug}`, devnet: slug.endsWith("-demo"),
      sides: sides.map((s) => ({ ...s, name: s.name || s.handle })),
    });
  }
  out.sort((a, b) => Date.parse(a.closesAt) - Date.parse(b.closesAt) || a.slug.localeCompare(b.slug));
  return out[0] ?? null;
}
