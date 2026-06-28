// @noble/hashes v2: blake2b lives in the "blake2.js" subpath (NOT "blake2b").
import { blake2b } from "@noble/hashes/blake2.js";
import type { AnswerReceipt } from "@cairn/core";

export function bytesToHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function digestHex(bytes: Uint8Array): string {
  return bytesToHex(blake2b(bytes, { dkLen: 32 }));
}

export function chainDigestHex(prevHex: string, digestHexValue: string): string {
  const prev = prevHex ? hexToBytes(prevHex) : new Uint8Array(0);
  const dig = hexToBytes(digestHexValue);
  const buf = new Uint8Array(prev.length + dig.length);
  buf.set(prev, 0);
  buf.set(dig, prev.length);
  return digestHex(buf);
}

// Deterministic JSON: sort keys recursively so the bytes stored to Walrus are
// reproducible and the verifier can re-derive the same digest.
function sortValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortValue);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortValue((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

export function canonicalReceiptBytes(receipt: AnswerReceipt): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(sortValue(receipt)));
}
