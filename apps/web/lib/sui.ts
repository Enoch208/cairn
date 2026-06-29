// @mysten/sui v2.20 moved the JSON-RPC client to the "jsonRpc" subpath:
// SuiClient -> SuiJsonRpcClient, getFullnodeUrl -> getJsonRpcFullnodeUrl.
// (Verified against installed deps; methods devInspectTransactionBlock,
// getObject, getOwnedObjects, getTransactionBlock all exist on it.)
import { SuiJsonRpcClient, getJsonRpcFullnodeUrl } from "@mysten/sui/jsonRpc";
import { Transaction } from "@mysten/sui/transactions";
import { bcs } from "@mysten/sui/bcs";
import { CAIRN } from "./cairn-config";
import { hexToBytes, bytesToHex } from "./digest";

// Sui JSON-RPC may return Move vector<u8> fields as a number[] or a base64 string.
function b64ToBytes(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function fieldToHex(v: unknown): string {
  if (Array.isArray(v)) return bytesToHex(Uint8Array.from(v as number[]));
  if (typeof v === "string") return bytesToHex(b64ToBytes(v));
  return "";
}

export const suiClient = new SuiJsonRpcClient({ url: getJsonRpcFullnodeUrl(CAIRN.network), network: CAIRN.network });

const target = (fn: string) => `${CAIRN.packageId}::${CAIRN.module}::${fn}`;

export function createPolicyTx(): Transaction {
  const tx = new Transaction();
  tx.moveCall({ target: target("create") });
  return tx;
}

export function setAccessTx(args: {
  ownerCap: string;
  policy: string;
  agent: string;
  namespace: string;
  allowed: boolean;
}): Transaction {
  const tx = new Transaction();
  tx.moveCall({
    target: target("set_access"),
    arguments: [
      tx.object(args.ownerCap),
      tx.object(args.policy),
      tx.pure.string(args.agent),
      tx.pure.string(args.namespace),
      tx.pure.bool(args.allowed),
    ],
  });
  return tx;
}

export function anchorReceiptTx(args: {
  policy: string;
  answerId: string;
  agent: string;
  used: string[];
  blocked: string[];
  digestHex: string;
  walrusBlob: string;
}): Transaction {
  const tx = new Transaction();
  tx.moveCall({
    target: target("anchor_receipt"),
    arguments: [
      tx.object(args.policy),
      tx.pure.string(args.answerId),
      tx.pure.string(args.agent),
      tx.pure.vector("string", args.used),
      tx.pure.vector("string", args.blocked),
      tx.pure.vector("u8", Array.from(hexToBytes(args.digestHex))),
      tx.pure.string(args.walrusBlob),
      tx.object(CAIRN.clockId),
    ],
  });
  return tx;
}

export async function readIsAllowed(
  agent: string,
  namespace: string,
  policyId: string = CAIRN.policyId,
): Promise<boolean> {
  const tx = new Transaction();
  tx.moveCall({
    target: target("is_allowed"),
    arguments: [
      tx.object(policyId),
      tx.pure.string(agent),
      tx.pure.string(namespace),
    ],
  });
  const res = await suiClient.devInspectTransactionBlock({
    transactionBlock: tx,
    sender: "0x0000000000000000000000000000000000000000000000000000000000000000",
  });
  const ret = res.results?.[0]?.returnValues?.[0];
  if (!ret) return false; // fail-closed: deny if the on-chain policy can't be read
  return bcs.Bool.parse(Uint8Array.from(ret[0])) === true;
}

export type OnChainReceipt = {
  id: string;
  policy: string;
  seq: string;
  answerId: string;
  agent: string;
  usedNamespaces: string[];
  blockedNamespaces: string[];
  allAuthorized: boolean;
  digestHex: string;
  prevDigestHex: string;
  chainDigestHex: string;
  walrusBlob: string;
  timestampMs: string;
};

export async function getReceipt(id: string): Promise<OnChainReceipt | null> {
  const obj = await suiClient.getObject({ id, options: { showContent: true } });
  const content = obj.data?.content;
  if (!content || content.dataType !== "moveObject") return null;
  const f = content.fields as Record<string, unknown>;
  return {
    id,
    policy: String(f.policy),
    seq: String(f.seq),
    answerId: String(f.answer_id),
    agent: String(f.agent),
    usedNamespaces: Array.isArray(f.used_namespaces) ? (f.used_namespaces as string[]) : [],
    blockedNamespaces: Array.isArray(f.blocked_namespaces) ? (f.blocked_namespaces as string[]) : [],
    allAuthorized: Boolean(f.all_authorized),
    digestHex: fieldToHex(f.digest),
    prevDigestHex: fieldToHex(f.prev_digest),
    chainDigestHex: fieldToHex(f.chain_digest),
    walrusBlob: String(f.walrus_blob),
    timestampMs: String(f.timestamp_ms),
  };
}

export async function findOwnerCap(
  address: string,
): Promise<{ ownerCap: string; policy: string } | null> {
  const owned = await suiClient.getOwnedObjects({
    owner: address,
    filter: { StructType: `${CAIRN.packageId}::${CAIRN.module}::OwnerCap` },
    options: { showContent: true },
  });
  const first = owned.data[0];
  if (!first?.data?.content || first.data.content.dataType !== "moveObject")
    return null;
  const fields = first.data.content.fields as Record<string, unknown>;
  return { ownerCap: first.data.objectId, policy: String(fields.policy) };
}
