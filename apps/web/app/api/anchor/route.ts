import { store } from "@/lib/store";
import { canonicalReceiptBytes, digestHex } from "@/lib/digest";
import type { AnswerReceipt } from "@cairn/core";

export async function POST(req: Request) {
  const { receipt } = (await req.json()) as { receipt: AnswerReceipt };
  const bytes = canonicalReceiptBytes(receipt);
  const digest = digestHex(bytes);
  // Store the SAME canonical bytes (parsed back to an object) so the verifier
  // re-derives an identical digest from the Walrus blob.
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  const { blobId } = await store.walrus.store(payload);
  const verified = await store.walrus.verify(blobId);
  return Response.json({ blobId, digestHex: digest, verified });
}
