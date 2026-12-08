import { describe, expect, it } from "vitest";
import { holdUntil, keyRing, memoryGate } from "./limits.ts";

const NOW = Date.parse("2026-12-06T10:00:30.000Z");

describe("memoryGate", () => {
  it("allows perMinute claims in one minute and starts again in the next", () => {
    let clock = NOW;
    const gate = memoryGate({ perMinute: 2, now: () => clock });
    expect([gate.claim(), gate.claim(), gate.claim()]).toEqual([true, true, false]);
    clock += 29_000;
    expect(gate.claim()).toBe(false);
    clock += 1_000;
    expect(gate.claim()).toBe(true);
  });

  it("cools down for the Retry-After, bounded to 60..900 s, and never shortens a longer cooldown", () => {
    let clock = NOW;
    const gate = memoryGate({ perMinute: 10, now: () => clock });
    gate.hold("5");
    expect(gate.held()).toBe(true);
    clock += 59_000;
    expect(gate.held()).toBe(true);
    clock += 1_000;
    expect(gate.held()).toBe(false);
    gate.hold("600");
    gate.hold("60");
    clock += 300_000;
    expect(gate.held()).toBe(true);
    expect(holdUntil("99999", NOW)).toBe(NOW + 900_000);
    expect(holdUntil(null, NOW)).toBe(NOW + 60_000);
    expect(holdUntil("soon", NOW)).toBe(NOW + 60_000);
  });

  it("marks one endpoint as outside the plan until its time, and no other", () => {
    let clock = NOW;
    const gate = memoryGate({ perMinute: 10, now: () => clock });
    gate.markUnsupported("candles:token", NOW + 1_000);
    expect(gate.unsupported("candles:token")).toBe(true);
    expect(gate.unsupported("quote")).toBe(false);
    clock += 1_000;
    expect(gate.unsupported("candles:token")).toBe(false);
  });
});

describe("keyRing", () => {
  it("rotates distinct, non-empty keys and skips a resting one until its rest ends", () => {
    let clock = NOW;
    const ring = keyRing(["a-key", " b-key ", "", "a-key"], () => clock);
    expect(ring.size()).toBe(2);
    expect([ring.next(), ring.next(), ring.next()]).toEqual(["a-key", "b-key", "a-key"]);
    ring.rest("a-key", NOW + 1_000);
    expect(ring.available()).toBe(1);
    expect([ring.next(), ring.next()]).toEqual(["b-key", "b-key"]);
    ring.rest("b-key", NOW + 1_000);
    expect(ring.next()).toBeUndefined();
    clock += 1_000;
    expect(ring.available()).toBe(2);
  });
});
