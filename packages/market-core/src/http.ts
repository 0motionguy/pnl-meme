/**
 * Read an upstream response without buffering beyond the caller's ceiling, or past the caller's deadline.
 *
 * Two ceilings, because a socket we do not control fails in two ways: it can send too much, and it can stop sending
 * without closing. The byte cap answers the first. `signal` answers the second: a body that stalls after its headers
 * would otherwise hold `reader.read()` open with no timer left to fire. When the signal fires the reader is cancelled
 * and the read rejects with a DOMException named `AbortError`.
 */

export type ReadBoundedOptions = {
  /** The caller's deadline. When it fires mid-body the reader is cancelled and the read rejects (`AbortError`). */
  signal?: AbortSignal;
};

export async function readBoundedResponse(
  response: Response,
  maxBytes: number,
  options: ReadBoundedOptions = {},
): Promise<{ text: string; truncated: boolean }> {
  const { signal } = options;
  if (signal?.aborted) {
    // Nothing is read for a caller who has already left, and the body is let go rather than left on the socket.
    void response.body?.cancel(signal.reason).catch(() => {});
    throw abortError();
  }
  if (!response.body) return { text: "", truncated: false };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";

  // Cancelling the reader is what makes a stalled `read()` settle at all. The cancel itself can reject (a stream that
  // already errored keeps its error); that rejection is nobody's answer, so it is swallowed, never left unhandled.
  const onAbort = () => void reader.cancel(signal?.reason).catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    while (true) {
      const { done, value } = await reader.read();
      // Checked after every read, not only before: per the Streams spec a cancelled reader's pending `read()` resolves
      // `{ done: true }`, the same shape as a body that ended cleanly. Without this line an abort mid-body would be
      // reported as a complete, parseable answer.
      if (signal?.aborted) throw abortError();
      if (done) return { text: text + decoder.decode(), truncated: false };
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { text, truncated: true };
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal?.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }
}

function abortError(): DOMException {
  return new DOMException("The response body was not read: the caller's deadline passed.", "AbortError");
}

export type BoundedJsonResult = { ok: true; value: unknown } | { ok: false; reason: "invalid" | "too_large" };

export async function readBoundedJsonResponse(
  response: Response,
  maxBytes: number,
  options: ReadBoundedOptions = {},
): Promise<BoundedJsonResult> {
  const body = await readBoundedResponse(response, maxBytes, options);
  if (body.truncated) return { ok: false, reason: "too_large" };
  try {
    return { ok: true, value: JSON.parse(body.text) as unknown };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
