import { describe, expect, it } from "vitest";
import { redact } from "./redact.ts";

describe("redact", () => {
  it("removes named secrets verbatim and URI-encoded, and keeps ordinary ids", () => {
    const secret = "my+secret/value=1234";
    const text = redact(`a ${secret} b ${encodeURIComponent(secret)} mint 9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump`, [secret]);
    expect(text).toBe("a [REDACTED] b [REDACTED] mint 9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump");
  });

  it("removes credentials in the usual places: query keys, headers, key=value, bearer tokens, CoinGecko keys", () => {
    expect(redact("GET https://x.test/a?x_cg_demo_api_key=abc123&page=2")).toBe("GET https://x.test/a?x_cg_demo_api_key=[REDACTED]&page=2");
    expect(redact("https://user:pw@x.test/")).toBe("https://[REDACTED]:[REDACTED]@x.test/");
    expect(redact("authorization: Bearer abc.def")).toBe("authorization: [REDACTED]");
    expect(redact("x-cg-pro-api-key=hunter2hunter2")).toBe("x-cg-pro-api-key=[REDACTED]");
    expect(redact("the key CG-AbCdEfGh12345678 leaked")).toBe("the key [REDACTED] leaked");
  });

  it("keeps a message on one line", () => {
    expect(redact("one\r\ntwo\tthree")).toBe("one two three");
  });
});
