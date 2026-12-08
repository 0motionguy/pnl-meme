import { describe, expect, it } from "vitest";
import { addressKey, isCandleInterval, isSolanaAddress, isTokenAddress, isTokenChain, solanaAddressBytes } from "./types.ts";

/** Addresses are the gate before anything reaches a URL. */
describe("addresses", () => {
  it("accepts a Solana mint only when it decodes to exactly 32 bytes", () => {
    expect(isSolanaAddress("9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump")).toBe(true);
    expect(isSolanaAddress("So11111111111111111111111111111111111111112")).toBe(true);
    expect(solanaAddressBytes("11111111111111111111111111111111")).toEqual(new Uint8Array(32));
    // Base58 of the right length that decodes to 31 or 33 bytes, and characters outside base58.
    expect(isSolanaAddress("1111111111111111111111111111111")).toBe(false);
    expect(isSolanaAddress("zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz")).toBe(false);
    expect(isSolanaAddress("0OIl1111111111111111111111111111")).toBe(false);
    expect(isSolanaAddress("../../key")).toBe(false);
  });

  it("checks the chain's own form, and keys EVM addresses lower-cased and Solana mints as they are", () => {
    const evm = "0xCEb8c0480A34375691A3ac54E18D88a9F26b7777";
    expect(isTokenAddress("bsc", evm)).toBe(true);
    expect(isTokenAddress("sol", evm)).toBe(false);
    expect(isTokenAddress("eth", "0x1234")).toBe(false);
    expect(isTokenAddress("solana", "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump")).toBe(true);
    expect(addressKey("base", evm)).toBe(evm.toLowerCase());
    expect(addressKey("sol", "9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump")).toBe("9Pq7aLAbhDG2tTnS22cm6kuysZVcZpLFE368HWuypump");
  });

  it("knows its chains and intervals", () => {
    expect(isTokenChain("sol")).toBe(true);
    expect(isTokenChain("solana")).toBe(false);
    expect(isCandleInterval("15s")).toBe(true);
    expect(isCandleInterval("2m")).toBe(false);
  });
});
