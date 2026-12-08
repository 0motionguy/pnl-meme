/**
 * The checks a paid source runs before it spends a request, and the in-memory defaults.
 *
 * Every request first asks the gate, in this order, and nothing is sent when a step says no:
 *   1. is this capability marked unsupported by the plan (a plan-restricted answer marks it for 24 h)?
 *   2. is the source cooling down (a 429 holds it for its Retry-After, bounded to 60..900 s)?
 *   3. is there budget left in this minute (every request counts toward the minute, refusals included)?
 *
 * The defaults live in this process's memory. Several processes sharing one key can each hold a share of the budget
 * (divide `perMinute`), or implement `SourceGate` over a shared store so the minute and the cooldown are one ledger.
 * A gate step that throws refuses the request: never spend on a step that could not be checked.
 */
export interface SourceGate {
  /** Claim one request in the current minute; false when the minute's share is spent. */
  claim(): boolean | Promise<boolean>;
  /** True while the source rests after a 429. */
  held(): boolean | Promise<boolean>;
  /** Rest the source for the upstream's Retry-After (seconds), bounded to 60..900 s; never shortens a longer rest. */
  hold(retryAfter: string | null): void | Promise<void>;
  /** True while `capability` is marked as not in the plan. */
  unsupported(capability: string): boolean | Promise<boolean>;
  markUnsupported(capability: string, until: number): void | Promise<void>;
}

export const HOLD_MIN_S = 60;
export const HOLD_MAX_S = 900;

/** When a hold for `retryAfter` (the header's seconds) ends. A missing or unreadable header rests the minimum. */
export function holdUntil(retryAfter: string | null, now: number): number {
  const seconds = Number(retryAfter);
  return now + Math.min(HOLD_MAX_S, Math.max(HOLD_MIN_S, Number.isFinite(seconds) ? seconds : HOLD_MIN_S)) * 1000;
}

/** The in-memory gate: a fixed one-minute window, a cooldown, and the plan marks. `now` is injectable for tests. */
export function memoryGate(options: { perMinute: number; now?: () => number }): SourceGate {
  const now = options.now ?? Date.now;
  const limit = Math.max(1, Math.trunc(options.perMinute));
  let minute = -1;
  let used = 0;
  let heldUntil = 0;
  const marks = new Map<string, number>();
  return {
    claim() {
      const current = Math.floor(now() / 60_000);
      if (current !== minute) {
        minute = current;
        used = 0;
      }
      if (used >= limit) return false;
      used++;
      return true;
    },
    held: () => heldUntil > now(),
    hold(retryAfter) {
      heldUntil = Math.max(heldUntil, holdUntil(retryAfter, now()));
    },
    unsupported: (capability) => (marks.get(capability) ?? 0) > now(),
    markUnsupported(capability, until) {
      marks.set(capability, Math.max(marks.get(capability) ?? 0, until));
    },
  };
}

/**
 * The keys a source sends, taken round-robin. A key the upstream refused (401/403) rests on its own for
 * {@link KEY_REST_MS}, so one revoked key in a ring does not stop the others; with every key resting, nothing is sent.
 */
export type KeyRing = {
  /** The next key that is not resting, or undefined when none is left. */
  next(): string | undefined;
  rest(key: string, until: number): void;
  /** Keys not resting now. */
  available(): number;
  size(): number;
};

export const KEY_REST_MS = 15 * 60_000;

export function keyRing(keys: readonly string[], now: () => number = Date.now): KeyRing {
  const ring = [...new Set(keys.map((key) => key.trim()).filter((key) => key !== ""))];
  const resting = new Map<string, number>();
  let cursor = 0;
  return {
    next() {
      for (let tried = 0; tried < ring.length; tried++) {
        const key = ring[cursor % ring.length]!;
        cursor = (cursor + 1) % ring.length;
        if ((resting.get(key) ?? 0) <= now()) return key;
      }
      return undefined;
    },
    rest(key, until) {
      resting.set(key, Math.max(resting.get(key) ?? 0, until));
    },
    available: () => ring.filter((key) => (resting.get(key) ?? 0) <= now()).length,
    size: () => ring.length,
  };
}
