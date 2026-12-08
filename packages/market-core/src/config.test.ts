import { describe, expect, it, vi } from "vitest";
import { DEFAULT_USES, readConfig, resolveConfig } from "./config.ts";

/**
 * Where the paid source sits: on whenever its key is set; `on: false` kills it; a config that cannot be read never
 * spends; each capability on its own.
 */
describe("the config, from what the caller hands in and the key", () => {
  it("is off without a key, whatever the config says", () => {
    for (const config of [null, { on: true }, { uses: { quote: "primary" } }]) {
      expect(resolveConfig(config, false)).toMatchObject({ on: false, state: "no_key" });
    }
  });

  it("is on with every default when the key is set and there is no config", () => {
    for (const config of [null, undefined]) {
      expect(resolveConfig(config, true)).toEqual({ on: true, state: "default", uses: DEFAULT_USES });
    }
    expect(DEFAULT_USES).toEqual({ candles: "primary", quote: "fill" });
  });

  it("is killed by on: false", () => {
    const config = resolveConfig({ on: false, uses: { candles: "primary" } }, true);
    expect(config).toMatchObject({ on: false, state: "killed" });
    expect(Object.values(config.uses).every((mode) => mode === "off")).toBe(true);
  });

  it("is off for a config it cannot read: a broken config never spends", () => {
    for (const config of ["1", 2, [], { on: "yes" }, { uses: ["candles"] }, { uses: null }]) {
      expect(resolveConfig(config, true)).toMatchObject({ on: false, state: "unreadable" });
    }
  });

  it("turns each capability on or off on its own, and turns off one whose mode it does not know", () => {
    expect(resolveConfig({ uses: { quote: "off" } }, true).uses).toEqual({ candles: "primary", quote: "off" });
    expect(resolveConfig({ uses: { candles: "off" } }, true).uses).toEqual({ candles: "off", quote: "fill" });
    expect(resolveConfig({ uses: { candles: "primray" } }, true).uses).toEqual({ candles: "off", quote: "fill" });
    expect(resolveConfig({ on: true, uses: { candles: "fill", nonsense: "primary", toString: "primary" } }, true))
      .toEqual({ on: true, state: "config", uses: { candles: "fill", quote: "fill" } });
  });
});

describe("reading the config", () => {
  it("calls no reader at all when the key is not set", async () => {
    const reader = vi.fn(() => ({ on: true }));
    expect(await readConfig(reader, false)).toMatchObject({ on: false, state: "no_key" });
    expect(reader).not.toHaveBeenCalled();
  });

  it("reads a function each time, and a reader that throws or rejects is off", async () => {
    const reader = vi.fn(async () => ({ on: false }));
    expect(await readConfig(reader, true)).toMatchObject({ on: false, state: "killed" });
    expect(reader).toHaveBeenCalledTimes(1);
    expect(await readConfig(() => { throw new Error("flag store down"); }, true)).toMatchObject({ on: false, state: "unreadable" });
    expect(await readConfig(async () => { throw new Error("flag store down"); }, true)).toMatchObject({ on: false, state: "unreadable" });
    expect(await readConfig({ uses: { quote: "primary" } }, true)).toMatchObject({ on: true, uses: { quote: "primary" } });
  });
});
