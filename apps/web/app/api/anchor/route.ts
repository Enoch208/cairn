import { store } from "@/lib/store";
import { canonicalReceiptBytes, digestHex } from "@/lib/digest";
import type { AnswerReceipt } from "@cairn/core";

export async function POST(req: Request) {
  const { receipt } = (await req.json()) as { receipt: AnswerReceipt };
  // The on-chain digest binds the CANONICAL content of the receipt. The verifier
  // re-canonicalizes the fetched blob before hashing, so Walrus's storage
  // serialization (key order / whitespace) does not need to be byte-exact.
  const digest = digestHex(canonicalReceiptBytes(receipt));
  const { blobId } = await store.walrus.store(receipt);
  const verified = await store.walrus.verify(blobId);
  return Response.json({ blobId, digestHex: digest, verified });
}
