import { describe, expect, it, vi } from "vitest";
import { coingeckoSource, factsFromInfo, holdersBeforeFromChart, tradesFromBody } from "./coingecko.ts";
import { createMarketCore } from "./index.ts";
import type { SourceGate } from "./limits.ts";

/**
 * A coin's facts (tokens/{address}/info, holders_chart and trades) on the documented shapes. The values are made up; no
 * request leaves the process.
 */

const KEY = "CG-unit-test-secret-0123456789abcdef";
const ROOT = "https://pro-api.coingecko.com/api/v3";
const NOW = Date.parse("2026-12-09T05:00:00.000Z");
const MINT = "8J69rbLTzWWgUJziFY8jeu5tDwEPBwUz4pKBMr5rpump";
const OTHER = "Dfh5DzRgSvvCFDoYc2ciTkMrbDfRKybA4SoFbPmApump";
const REF = { chain: "sol" as const, address: MINT };

const info = (attributes: Record<string, unknown> = {}) => ({
  data: {
    id: `solana_${MINT}`, type: "token",
    attributes: {
      address: MINT, name: "Coin A", symbol: "COINA", gt_score: 62.6, gt_score_details: { pool: 50, holders: 60 },
      holders: { count: 2037, distribution_percentage: { top_10: "31.9", "11_20": "9.1", rest: "40" }, last_updated: "2026-12-09T04:51:09Z" },
      mint_authority: "no", freeze_authority: "no", is_honeypot: "unknown", developer_holding_percentage: "1.25",
      launchpad_details: { graduation_percentage: 100, completed: true, completed_at: "2026-10-13T16:51:31.000Z" },
      ...attributes,
    },
  },
});

const chart = (rows: unknown[]) => ({ data: { id: "x", type: "token_holders_chart", attributes: { token_holders_list: rows } } });

const trade = (kind: string, usd: string, at: string, anomalous = false) => ({
  id: `solana_${at}_${kind}`, type: "trade",
  attributes: { block_timestamp: at, kind, volume_in_usd: usd, is_anomalous: anomalous, tx_from_address: "w", pool_dex: "meteora" },
});

const TRADES = {
  data: [
    trade("buy", "100", "2026-12-09T04:59:00Z"),
    trade("sell", "40", "2026-12-09T04:58:00Z"),
    trade("buy", "60", "2026-12-09T04:57:00Z"),
    trade("buy", "999999", "2026-12-09T04:56:30Z", true),
    trade("sell", "10", "2026-12-09T04:55:00Z"),
  ],
};

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function harness(answers: Record<string, () => Response>, gateOver: Partial<SourceGate> = {}) {
  const urls: string[] = [];
  const marks = new Map<string, number>();
  const gate: SourceGate = {
    claim: () => true, held: () => false, hold: () => undefined,
    unsupported: (capability: string) => (marks.get(capability) ?? 0) > NOW,
    markUnsupported: (capability: string, until: number) => { marks.set(capability, until); },
    ...gateOver,
  };
  const logs: string[] = [];
  const fetchFake = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    urls.push(url);
    const path = url.slice(ROOT.length);
    const hit = Object.entries(answers).find(([prefix]) => path.startsWith(prefix));
    if (hit === undefined) throw new Error(`no answer scripted for ${path}`);
    return hit[1]();
  }) as unknown as typeof fetch;
  const source = coingeckoSource({ apiKey: KEY, plan: "pro", now: () => NOW, gate, fetch: fetchFake, log: (l) => logs.push(l) });
  if (source === null) throw new Error("the source should be built with a key");
  return { source, urls, logs, marks };
}

const BASE = `/onchain/networks/solana/tokens/${MINT}`;

describe("the pure readers", () => {
  it("reads the score, holders, top-10 share, authorities and graduation from a token info body", () => {
    expect(factsFromInfo(info(), REF)).toEqual({
      score: 62.6, holders: 2037, top10Pct: 31.9, devPct: 1.25, mintAuthority: "renounced", freezeAuthority: "renounced",
      graduatedAt: Date.parse("2026-10-13T16:51:31.000Z"),
    });
  });

  it("says an authority is held for yes or a holder's address, and unknown when upstream does not state it", () => {
    const read = factsFromInfo(info({ mint_authority: "yes", freeze_authority: OTHER, launchpad_details: null }), REF);
    expect(read).toMatchObject({ mintAuthority: "held", freezeAuthority: "held", graduatedAt: null });
    expect(factsFromInfo(info({ mint_authority: null, freeze_authority: "maybe" }), REF)).toMatchObject({ mintAuthority: null, freezeAuthority: null });
  });

  it("leaves an impossible figure unknown and refuses a body about another coin or of another shape", () => {
    expect(factsFromInfo(info({ gt_score: 140, holders: { count: -3, distribution_percentage: { top_10: "abc" } } }), REF))
      .toMatchObject({ score: null, holders: null, top10Pct: null });
    expect(factsFromInfo(info({ address: OTHER }), REF)).toBeNull();
    expect(factsFromInfo({ data: [] }, REF)).toBeNull();
  });

  it("finds the oldest holder count of a chart, skipping rows that do not parse", () => {
    const body = chart([["2026-12-05T00:00:00Z", 1500], ["not a time", 1], ["2026-12-02T05:05:17.408Z", 1362], ["2026-12-03T00:00:00Z", "x"]]);
    expect(holdersBeforeFromChart(body)).toEqual({ count: 1362, at: Date.parse("2026-12-02T05:05:17.408Z") });
    expect(holdersBeforeFromChart(chart([]))).toBeNull();
    expect(holdersBeforeFromChart({ data: null })).toBeNull();
  });

  it("counts how the latest trades lean, leaving anomalous trades out, over the minutes they span", () => {
    expect(tradesFromBody(TRADES)).toEqual({ count: 4, minutes: 4, buys: 2, sells: 2, buyUsd: 160, sellUsd: 50 });
    expect(tradesFromBody({ data: [trade("buy", "5", "2026-12-09T04:59:00Z", true)] })).toBeNull();
    expect(tradesFromBody({ data: [{ attributes: { kind: "swap" } }] })).toBeNull();
  });
});

describe("facts", () => {
  it("asks info, the 7-day holders chart and the trades with the key in the header, and joins them", async () => {
    const { source, urls } = harness({
      [`${BASE}/info`]: () => json(200, info()),
      [`${BASE}/holders_chart`]: () => json(200, chart([["2026-12-02T05:05:17.408Z", 1362]])),
      [`${BASE}/trades`]: () => json(200, TRADES),
    });
    const facts = await source.facts!(REF);
    expect(urls).toEqual([`${ROOT}${BASE}/info`, `${ROOT}${BASE}/holders_chart?days=7`, `${ROOT}${BASE}/trades`]);
    expect(facts).toEqual({
      address: MINT, score: 62.6, holders: 2037, holdersBefore: 1362, holdersBeforeAt: Date.parse("2026-12-02T05:05:17.408Z"),
      top10Pct: 31.9, devPct: 1.25, mintAuthority: "renounced", freezeAuthority: "renounced",
      graduatedAt: Date.parse("2026-10-13T16:51:31.000Z"), trades: { count: 4, minutes: 4, buys: 2, sells: 2, buyUsd: 160, sellUsd: 50 }, asOf: NOW,
    });
  });

  it("keeps the info when the plan refuses the paid reads, and marks each refused read on its own", async () => {
    const refused = () => json(401, { status: { error_code: 10005, error_message: "plan" } });
    const { source, marks, logs } = harness({ [`${BASE}/info`]: () => json(200, info()), [`${BASE}/holders_chart`]: refused, [`${BASE}/trades`]: refused });
    const facts = await source.facts!(REF);
    expect(facts).toMatchObject({ holders: 2037, holdersBefore: null, trades: null });
    expect([...marks.keys()].sort()).toEqual(["facts:holders", "facts:trades"]);
    expect(logs.join("\n")).not.toContain(KEY);
  });

  it("stops after a 429 without asking the rest, and answers null when nothing was read", async () => {
    let held = false;
    const { source, urls } = harness(
      { [`${BASE}/info`]: () => { held = true; return json(429, {}); } },
      { held: () => held, hold: () => undefined },
    );
    expect(await source.facts!(REF)).toBeNull();
    expect(urls).toHaveLength(1);
  });

  it("refuses an address that is not the chain's form without a request", async () => {
    const { source, urls } = harness({});
    expect(await source.facts!({ chain: "sol", address: "../../etc/passwd" })).toBeNull();
    expect(urls).toHaveLength(0);
  });
});

describe("core.facts", () => {
  it("is null without a key and when the config turns CoinGecko off, and never throws", async () => {
    expect(await createMarketCore().facts(REF)).toBeNull();
    const fetchSpy = vi.fn(async () => json(200, info()));
    const killed = createMarketCore({ coingecko: { apiKey: KEY, plan: "pro", fetch: fetchSpy as unknown as typeof fetch }, config: { on: false } });
    expect(await killed.facts(REF)).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    const broken = createMarketCore({ coingecko: { apiKey: KEY, plan: "pro", fetch: (async () => { throw new Error("down"); }) as unknown as typeof fetch, log: () => undefined } });
    expect(await broken.facts(REF)).toBeNull();
  });
});
