import { describe, expect, it } from "vitest";
import { pickMatch, type PredictMarket } from "./predict.ts";

const NOW = Date.parse("2026-12-09T00:00:00Z");
/** A subject as the market list sends it */
const subject = (handle: string) => ({ kind: "trader", name: handle, handle, face: `https://img.example/${handle}.jpg` });
/** A side as the card gets it */
const side = (handle: string) => ({ name: handle, handle, face: `https://img.example/${handle}.jpg` });
const market = (slug: string, closesAt: string, extra: Partial<PredictMarket> = {}): PredictMarket => ({
  slug, category: "platforms", closesAt, question: `Who earns more on Hyperliquid: ${slug}?`, subjects: [subject("a"), subject("b")], ...extra,
});

describe("pickMatch", () => {
  it("picks the open head-to-head that closes soonest, whatever its category, and links its own page", () => {
    const m = pickMatch([market("later-demo", "2026-12-09T12:00:00Z", { category: "trader_vs" }), market("sooner-demo", "2026-12-09T06:00:00Z", { category: "clan_wars" })], NOW);
    expect(m).toEqual({
      slug: "sooner-demo", question: "Who earns more on Hyperliquid: sooner-demo?", closesAt: "2026-12-09T06:00:00.000Z",
      url: "https://pnl.meme/predict/sooner-demo", devnet: true, sides: [side("a"), side("b")],
    });
  });

  it("skips closed markets, a trader against an asset, field markets, faceless sides, odd slugs, non-https pictures and a venue the page does not name", () => {
    const skipped = [
      market("closed-demo", "2026-12-08T23:59:59Z"),
      market("vs-btc-demo", "2026-12-09T06:00:00Z", { subjects: [subject("a"), { kind: "asset", name: "BTC", handle: null, face: "/logos/tickers/BTC.png" }] }),
      market("three-demo", "2026-12-09T06:00:00Z", { subjects: [subject("a"), subject("b"), subject("c")] }),
      market("no-face-demo", "2026-12-09T06:00:00Z", { subjects: [subject("a"), { ...subject("b"), face: null }] }),
      market("plain-http-demo", "2026-12-09T06:00:00Z", { subjects: [subject("a"), { ...subject("b"), face: "http://img.example/b.jpg" }] }),
      market("../../etc", "2026-12-09T06:00:00Z"),
      market("elsewhere-demo", "2026-12-09T06:00:00Z", { question: "Who earns more on another terminal?" }),
    ];
    expect(pickMatch(skipped, NOW)).toBeNull();
  });

  it("skips two traders who wear the same platform or clan, and keeps two who do not", () => {
    const named = (handle: string, tag: string) => ({ ...subject(handle), name: `${handle} (${tag})` });
    const same = market("same-demo", "2026-12-09T06:00:00Z", { subjects: [named("a", "Pump.fun"), named("b", "pump.fun ")] });
    const differ = market("differ-demo", "2026-12-09T07:00:00Z", { subjects: [named("a", "Pump.fun"), named("b", "FOMO")] });
    expect(pickMatch([same, differ], NOW)?.slug).toBe("differ-demo");
    expect(pickMatch([same], NOW)).toBeNull();
  });

  it("says when a market is not a Devnet test market, and falls back to the handle for a missing name", () => {
    const m = pickMatch([market("mainnet-match", "2026-12-09T06:00:00Z", { subjects: [{ ...subject("a"), name: "" }, subject("b")] })], NOW);
    expect(m?.devnet).toBe(false);
    expect(m?.sides[0]?.name).toBe("a");
  });
});
