/**
 * Quote one Solana mint and print its last 12 one-hour candles, through the market core.
 *
 *   COINGECKO_API_KEY=CG-... COINGECKO_PLAN=demo node --experimental-strip-types examples/quote-and-candles.ts [mint]
 *
 * COINGECKO_PLAN is `demo` (a free Demo key) or `pro` (a paid key). Node 23.6+ runs TypeScript without the flag.
 */
import { createMarketCore, isSolanaAddress, type Candle, type CoingeckoPlan } from "@pnl/market-core";

const DEFAULT_MINT = "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump";

const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
const plan = (process.env.COINGECKO_PLAN?.trim().toLowerCase() || "demo") as CoingeckoPlan;
const mint = process.argv[2]?.trim() || DEFAULT_MINT;

if (apiKey === "") {
  console.error("Set COINGECKO_API_KEY (and COINGECKO_PLAN=demo or pro) to run this example.");
  process.exit(1);
}
if (plan !== "demo" && plan !== "pro") {
  console.error(`COINGECKO_PLAN must be "demo" or "pro", not "${plan}".`);
  process.exit(1);
}
if (!isSolanaAddress(mint)) {
  console.error(`Not a Solana mint: ${mint}`);
  process.exit(1);
}

const core = createMarketCore({ coingecko: { apiKey, plan } });

const usd = (value: number | null, digits = 6): string => {
  if (value === null) return "-";
  if (value !== 0 && Math.abs(value) < 0.01) return `$${value.toPrecision(digits)}`;
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
};
const pct = (value: number | null): string => (value === null ? "-" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`);

const quotes = await core.quote("sol", [mint], {
  onRefused: (_addresses, error) => console.error(`quote refused: ${error instanceof Error ? error.message : String(error)}`),
});
const quote = quotes.get(mint);

if (quote === undefined) {
  console.log(`${mint}: unknown (no source could answer it)`);
} else {
  console.log(`${quote.symbol ?? "?"} (${quote.name ?? "unnamed"})  ${mint}`);
  console.log(`  price      ${usd(quote.priceUsd)}   24h ${pct(quote.change24hPct)}   1h ${pct(quote.change1hPct)}   5m ${pct(quote.change5mPct)}`);
  console.log(`  market cap ${usd(quote.marketCapUsd)}   liquidity ${usd(quote.liquidityUsd)}   24h volume ${usd(quote.volume24hUsd)}`);
  console.log(`  24h trades ${quote.buys24h ?? "-"} buys / ${quote.sells24h ?? "-"} sells`);
}

const read = await core.candles({ chain: "sol", address: mint }, "1h", { limit: 12 });
console.log(`\nLast ${read.candles.length} one-hour candles (${read.status}):`);
if (read.candles.length > 0) {
  const header = ["hour (UTC)", "open", "high", "low", "close", "volume"];
  const rows = read.candles.slice(-12).map((bar: Candle) => [
    new Date(bar.t).toISOString().slice(0, 16).replace("T", " "),
    usd(bar.o), usd(bar.h), usd(bar.l), usd(bar.c), usd(bar.v),
  ]);
  const widths = header.map((title, i) => Math.max(title.length, ...rows.map((row) => row[i]!.length)));
  const line = (cells: string[]) => cells.map((cell, i) => (i === 0 ? cell.padEnd(widths[i]!) : cell.padStart(widths[i]!))).join("  ");
  console.log(line(header));
  console.log(widths.map((width) => "-".repeat(width)).join("  "));
  for (const row of rows) console.log(line(row));
}
