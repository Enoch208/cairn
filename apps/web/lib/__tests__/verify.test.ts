import { describe, it, expect } from "vitest";
import { chainOk, digestMatches } from "../verify";
import { digestHex, chainDigestHex, canonicalReceiptBytes } from "../digest";

describe("verify pure checks", () => {
  it("chainOk true when chain_digest = blake2b256(prev ++ digest)", () => {
    const prev = "ab".repeat(32);
    const dig = "cd".repeat(32);
    const chain = chainDigestHex(prev, dig);
    expect(chainOk(prev, dig, chain)).toBe(true);
    expect(chainOk(prev, dig, "00".repeat(32))).toBe(false);
  });

  it("digestMatches re-canonicalizes the blob (ignores key order + spacing)", () => {
    const receipt = { answerId: "x", agentId: "agent-a" } as never;
    const expected = digestHex(canonicalReceiptBytes(receipt));
    // Same content as Walrus might re-serialize it: different key order + spaces.
    const blob = new TextEncoder().encode('{ "agentId":"agent-a",  "answerId":"x" }');
    expect(digestMatches(blob, expected)).toBe(true);
    expect(digestMatches(blob, "00".repeat(32))).toBe(false);
  });
});
