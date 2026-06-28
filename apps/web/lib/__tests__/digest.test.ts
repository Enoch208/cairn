import { describe, it, expect } from "vitest";
import {
  digestHex,
  chainDigestHex,
  canonicalReceiptBytes,
  bytesToHex,
  hexToBytes,
} from "../digest";
import type { AnswerReceipt } from "@cairn/core";

// BLAKE2b-256 known-answer vector for ASCII "abc".
// MUST equal the Move test `blake2b256(b"abc")` golden value (Task 4 Step 1).
const ABC_B2B256 =
  "bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319";

describe("digest", () => {
  it("blake2b256('abc') matches the cross-impl golden vector", () => {
    expect(digestHex(new TextEncoder().encode("abc"))).toBe(ABC_B2B256);
  });

  it("digestHex is 32 bytes (64 hex chars) and deterministic", () => {
    const d = digestHex(new TextEncoder().encode("hello cairn"));
    expect(d).toHaveLength(64);
    expect(d).toBe(digestHex(new TextEncoder().encode("hello cairn")));
  });

  it("chainDigestHex concatenates prev ++ digest in order", () => {
    const prev = "00".repeat(32);
    const dig = "11".repeat(32);
    const expected = digestHex(hexToBytes(prev + dig));
    expect(chainDigestHex(prev, dig)).toBe(expected);
  });

  it("empty prev chains over digest only", () => {
    const dig = "22".repeat(32);
    expect(chainDigestHex("", dig)).toBe(digestHex(hexToBytes(dig)));
  });

  it("canonicalReceiptBytes is stable regardless of key insertion order", () => {
    const a = { answerId: "x", agentId: "agent-a" } as unknown as AnswerReceipt;
    const b = { agentId: "agent-a", answerId: "x" } as unknown as AnswerReceipt;
    expect(bytesToHex(canonicalReceiptBytes(a))).toBe(
      bytesToHex(canonicalReceiptBytes(b)),
    );
  });
});
