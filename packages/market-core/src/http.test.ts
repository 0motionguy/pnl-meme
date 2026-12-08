import { describe, expect, it } from "vitest";
import { readBoundedJsonResponse, readBoundedResponse } from "./http.ts";

function streamed(chunks: string[], stallAfter = false): Response {
  const encoder = new TextEncoder();
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(encoder.encode(chunks[index++]!));
      else if (!stallAfter) controller.close();
      // Stalled: never enqueues, never closes.
    },
  });
  return new Response(body);
}

describe("readBoundedResponse", () => {
  it("reads a body under the cap, and stops at the cap", async () => {
    expect(await readBoundedResponse(streamed(["ab", "cd"]), 10)).toEqual({ text: "abcd", truncated: false });
    expect(await readBoundedResponse(streamed(["abcd", "efgh"]), 6)).toEqual({ text: "abcd", truncated: true });
  });

  it("rejects with AbortError when the deadline fires mid-body, instead of hanging on a stalled socket", async () => {
    const controller = new AbortController();
    const pending = readBoundedResponse(streamed(["{\"a\":"], true), 1_000, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });

  it("reads nothing for a caller whose deadline already passed", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(readBoundedResponse(streamed(["x"]), 10, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("readBoundedJsonResponse", () => {
  it("parses JSON, and says why it could not", async () => {
    expect(await readBoundedJsonResponse(streamed(["{\"a\":1}"]), 100)).toEqual({ ok: true, value: { a: 1 } });
    expect(await readBoundedJsonResponse(streamed(["{nope"]), 100)).toEqual({ ok: false, reason: "invalid" });
    expect(await readBoundedJsonResponse(streamed(["[1,2,3,4,5,6]"]), 4)).toEqual({ ok: false, reason: "too_large" });
  });
});
