import type { Capability } from "./source.ts";

/**
 * Where the paid source sits in the order, one capability at a time.
 *
 *   no key                          off: CoinGecko is never asked; the order is your own sources alone
 *   key, no config                  on, every capability at its default (below)
 *   key, `{ on: false }`            off: the kill switch
 *   key, `{ on?: true, uses?: { <capability>: <mode> } }`
 *                                   on; a capability's mode overrides its default. A mode this module does not know
 *                                   turns THAT capability off (a typo never spends); an unknown capability is ignored
 *   key, anything else              off: a config that cannot be read never spends
 *
 * Modes: `primary` (asked before your sources), `fill` (asked after them, only for what they left absent), `off` (never
 * asked). Each capability is separate, so one can run alone: `{ uses: { quote: "off" } }` keeps candles and stops the
 * quote fill.
 *
 * The config may be read on every call (pass a function to `createMarketCore`), so it works as a live kill switch: flip
 * a flag and the next read obeys it. A read that throws counts as unreadable: off.
 */

export type UseMode = "primary" | "fill" | "off";
export const USE_MODES: readonly UseMode[] = ["primary", "fill", "off"];

export type MarketCoreConfig = {
  on?: boolean;
  uses?: Partial<Record<Capability, UseMode>>;
};

/**
 * The defaults: candles first from the paid source (one request answers up to 1,000 bars), the quote only for what an
 * earlier source left absent (a quote batch is cheap to fill and expensive to duplicate). With no other source
 * plugged in, `fill` and `primary` give the same order.
 */
export const DEFAULT_USES: Readonly<Record<Capability, UseMode>> = {
  quote: "fill",
  candles: "primary",
};

export type ConfigState = "no_key" | "killed" | "unreadable" | "default" | "config";

export type ResolvedConfig = {
  on: boolean;
  state: ConfigState;
  uses: Readonly<Record<Capability, UseMode>>;
};

const OFF_USES: Readonly<Record<Capability, UseMode>> = { quote: "off", candles: "off" };

/** The paid source off, in a named state. */
export const offConfig = (state: ConfigState): ResolvedConfig => ({ on: false, state, uses: OFF_USES });

/** PURE: the config from what the caller handed in and whether a key is set. Validated by hand, value by value. */
export function resolveConfig(input: unknown, keySet: boolean): ResolvedConfig {
  if (!keySet) return offConfig("no_key");
  if (input === null || input === undefined) return { on: true, state: "default", uses: DEFAULT_USES };
  if (typeof input !== "object" || Array.isArray(input)) return offConfig("unreadable");
  const record = input as { on?: unknown; uses?: unknown };
  if (record.on === false) return offConfig("killed");
  if (record.on !== undefined && record.on !== true) return offConfig("unreadable");
  const uses: Record<Capability, UseMode> = { ...DEFAULT_USES };
  if (record.uses !== undefined) {
    if (record.uses === null || typeof record.uses !== "object" || Array.isArray(record.uses)) return offConfig("unreadable");
    for (const [use, mode] of Object.entries(record.uses as Record<string, unknown>)) {
      if (!Object.hasOwn(DEFAULT_USES, use)) continue;
      uses[use as Capability] = (USE_MODES as readonly unknown[]).includes(mode) ? (mode as UseMode) : "off";
    }
  }
  return { on: true, state: "config", uses };
}

export type ConfigInput = MarketCoreConfig | null | undefined;
export type ConfigReader = ConfigInput | (() => ConfigInput | Promise<ConfigInput>);

/** Read the config now. A reader that throws or rejects never spends: off. */
export async function readConfig(reader: ConfigReader, keySet: boolean): Promise<ResolvedConfig> {
  if (!keySet) return offConfig("no_key");
  let input: unknown;
  try {
    input = typeof reader === "function" ? await reader() : reader;
  } catch {
    return offConfig("unreadable");
  }
  return resolveConfig(input, true);
}
