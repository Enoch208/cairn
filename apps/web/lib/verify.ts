import { digestHex, chainDigestHex, canonicalReceiptBytes } from "./digest";
import { getReceipt, readIsAllowed, type OnChainReceipt } from "./sui";
import { CAIRN } from "./cairn-config";

export function chainOk(prevHex: string, digHex: string, chainDigest: string): boolean {
  return chainDigestHex(prevHex, digHex) === chainDigest;
}

// Re-canonicalize the fetched blob before hashing so the check is robust to how
// Walrus serialized the stored JSON (key order / whitespace). The on-chain
// digest binds the canonical CONTENT of the receipt, not the exact stored bytes.
export function digestMatches(blobBytes: Uint8Array, expectedDigestHex: string): boolean {
  try {
    const obj = JSON.parse(new TextDecoder().decode(blobBytes));
    return digestHex(canonicalReceiptBytes(obj)) === expectedDigestHex;
  } catch {
    return false;
  }
}

export type VerifyResult = {
  found: boolean;
  checks: { label: string; ok: boolean; detail: string }[];
  receipt: OnChainReceipt | null;
};

const AGGREGATOR =
  process.env.NEXT_PUBLIC_WALRUS_AGGREGATOR ??
  process.env.WALRUS_AGGREGATOR ??
  "https://aggregator.walrus-testnet.walrus.space";

export async function verifyReceipt(id: string): Promise<VerifyResult> {
  const receipt = await getReceipt(id);
  if (!receipt) return { found: false, checks: [], receipt: null };

  const checks: VerifyResult["checks"] = [];

  // 1. Chain link intact
  const linkOk = chainOk(receipt.prevDigestHex, receipt.digestHex, receipt.chainDigestHex);
  checks.push({ label: "Hash chain intact", ok: linkOk, detail: `chain_digest = blake2b256(prev ++ digest)` });

  // 2. Content binding: Walrus blob hashes to on-chain digest
  let blobOk = false;
  let blobDetail = "blob unreachable";
  try {
    const res = await fetch(`${AGGREGATOR}/v1/blobs/${receipt.walrusBlob}`);
    if (res.ok) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      blobOk = digestMatches(bytes, receipt.digestHex);
      blobDetail = blobOk ? "Walrus blob matches on-chain digest" : "digest mismatch";
    }
  } catch {
    blobDetail = "blob fetch failed";
  }
  checks.push({ label: "Content binding (Walrus ↔ chain)", ok: blobOk, detail: blobDetail });

  // 3. Authorization recompute against the live policy
  const verdicts = await Promise.all(
    receipt.usedNamespaces.map((ns) => readIsAllowed(receipt.agent, ns, receipt.policy)),
  );
  const recomputed = verdicts.every(Boolean);
  const authOk = recomputed === receipt.allAuthorized;
  checks.push({
    label: "Authorization recomputed",
    ok: authOk,
    detail: `on-chain policy ⇒ ${recomputed ? "authorized" : "violation"}; receipt claims ${receipt.allAuthorized ? "authorized" : "violation"}`,
  });

  return { found: true, checks, receipt };
}
