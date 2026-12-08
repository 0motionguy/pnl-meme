/**
 * The PNL coin page as a Cloudflare Worker: `public/` is served as static assets, every /api/* request goes to app.ts,
 * the same handler `server.ts` runs locally.
 *
 *   npx wrangler secret put COINGECKO_API_KEY --config apps/coin-page/wrangler.jsonc
 *   npx wrangler deploy --config apps/coin-page/wrangler.jsonc
 */
import { createApp } from "./app.ts";
import data from "./positions.json" with { type: "json" };
import type { Position } from "./positions.ts";

type Env = {
  COINGECKO_API_KEY: string;
  COINGECKO_PLAN?: string;
  SOLANA_RPC_URL?: string;
  ASSETS: { fetch(req: Request): Promise<Response> };
};

let api: ((req: Request) => Promise<Response>) | null = null;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (!new URL(req.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    if (!env.COINGECKO_API_KEY) return new Response(JSON.stringify({ error: "COINGECKO_API_KEY is not set" }), { status: 500 });
    api ??= createApp({ apiKey: env.COINGECKO_API_KEY, plan: env.COINGECKO_PLAN, rpcUrl: env.SOLANA_RPC_URL, positions: data.positions as Position[] });
    return api(req);
  },
};
