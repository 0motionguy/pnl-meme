/**
 * The PNL coin page on your machine. Run it, open http://127.0.0.1:4400, pick a position or paste a mint.
 *
 *   COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo node apps/coin-page/server.ts     (or: npm run coin-page)
 *
 * This file only serves `public/` and hands every /api/* request to app.ts, the same handler the Cloudflare Worker
 * (worker.ts) runs. What the page shows: the traders board (open positions of ranked PNL traders, marked to now by
 * CoinGecko), the coin's market and chart, a ticket that quotes 0.1 / 0.5 / 1 / 5 SOL with its risk line, and the top
 * of PNL's perps leaderboard (Hyperliquid traders). Signing happens on pnl.meme with the viewer's own wallet; this page never builds or signs a
 * transaction.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createApp } from "./app.ts";
import type { Position } from "./positions.ts";

const PORT = Number(process.env.PORT) || 4400;
const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
if (!apiKey) { console.error("Set COINGECKO_API_KEY (a free Demo key works) and, for a paid key, COINGECKO_PLAN=pro."); process.exit(1); }

const here = new URL(".", import.meta.url);
const { positions } = JSON.parse(await readFile(new URL("positions.json", here), "utf8")) as { positions: Position[] };
const api = createApp({ apiKey, plan: process.env.COINGECKO_PLAN, rpcUrl: process.env.SOLANA_RPC_URL, positions });

/** The files under public/ the page uses; nothing else on disk is reachable */
const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", png: "image/png", jpg: "image/jpeg", webp: "image/webp" };
const STATIC = /^\/(?:index\.html|facts-view\.js|logo\.png|faces\/[a-z0-9_]+\.(?:jpg|png|webp))$/;

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  if (req.method === "GET" && STATIC.test(path)) {
    try {
      const body = await readFile(new URL(`public${path}`, here));
      res.writeHead(200, { "content-type": TYPES[path.split(".").pop()!]!, "x-content-type-options": "nosniff" });
      return res.end(body);
    } catch { /* falls through to 404 */ }
  }
  if (!url.pathname.startsWith("/api/")) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("not found"); }
  const answer = await api(new Request(url, { method: req.method }));
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(Buffer.from(await answer.arrayBuffer()));
}).listen(PORT, "127.0.0.1", () => console.log(`PNL coin page on http://127.0.0.1:${PORT}`));
