"use client";

import { useState } from "react";
import { useSignAndExecuteTransaction, useCurrentAccount } from "@mysten/dapp-kit";
import { GradientButton } from "@/components/ui/Buttons";
import { Badge } from "@/components/ui/Badge";
import { Icon, AnchorIcon, VerifiedIcon } from "@/components/icons";
import { anchorReceipt } from "@/lib/api";
import { anchorReceiptTx } from "@/lib/sui";
import { CAIRN, EXPLORER_OBJ } from "@/lib/cairn-config";
import type { AnswerReceipt } from "@cairn/core";

type Props = { receipt: AnswerReceipt };

type State =
  | { status: "idle" }
  | { status: "walrus" }
  | { status: "signing" }
  | { status: "done"; blobId: string; objectId: string }
  | { status: "error"; message: string };

export function AnchorButton({ receipt }: Props) {
  const [state, setState] = useState<State>({ status: "idle" });
  const account = useCurrentAccount();
  const { mutateAsync: signAndExecute } = useSignAndExecuteTransaction();

  async function handleClick() {
    if (state.status === "walrus" || state.status === "signing" || state.status === "done") return;
    if (!account) { setState({ status: "error", message: "Connect a wallet first" }); return; }
    try {
      setState({ status: "walrus" });
      const { blobId, digestHex } = await anchorReceipt(receipt);

      setState({ status: "signing" });
      const tx = anchorReceiptTx({
        policy: CAIRN.policyId,
        answerId: receipt.answerId,
        agent: receipt.agentId,
        used: receipt.usedMemories.map((m) => m.namespace),
        blocked: receipt.blockedNamespaces,
        digestHex,
        walrusBlob: blobId,
      });
      const res = await signAndExecute({ transaction: tx });
      const created = await fetchCreatedReceiptId(res.digest);
      setState({ status: "done", blobId, objectId: created });
    } catch (e) {
      setState({ status: "error", message: e instanceof Error ? e.message : "Anchor failed" });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <GradientButton
        size="sm"
        onClick={() => { void handleClick(); }}
        className={state.status === "walrus" || state.status === "signing" || state.status === "done" ? "pointer-events-none opacity-60" : ""}
      >
        <Icon icon={AnchorIcon} size={15} aria-hidden />
        {state.status === "walrus" ? "Storing on Walrus…" : state.status === "signing" ? "Sign in wallet…" : "Anchor proof on-chain"}
      </GradientButton>

      {state.status === "done" && (
        <div className="flex flex-col gap-2">
          <span className="font-mono text-xs text-muted">blob:{state.blobId}</span>
          <div className="flex items-center gap-3">
            <Badge variant="success"><Icon icon={VerifiedIcon} size={13} aria-hidden />Minted</Badge>
            <a className="text-xs text-accent underline" href={EXPLORER_OBJ(state.objectId)} target="_blank" rel="noreferrer">view object ↗</a>
            <a className="text-xs text-accent underline" href={`/verify/${state.objectId}`} target="_blank" rel="noreferrer">verify ↗</a>
          </div>
        </div>
      )}

      {state.status === "error" && <p className="text-xs text-danger">{state.message}</p>}
    </div>
  );
}

// The created Receipt is the only object created with the package type; read it
// back from the transaction's object changes (after it is indexed).
async function fetchCreatedReceiptId(digest: string): Promise<string> {
  const { suiClient } = await import("@/lib/sui");
  await suiClient.waitForTransaction({ digest });
  const tx = await suiClient.getTransactionBlock({ digest, options: { showObjectChanges: true } });
  const created = (tx.objectChanges ?? []).find(
    (c) => c.type === "created" && "objectType" in c && c.objectType.endsWith("::access::Receipt"),
  );
  if (!created || !("objectId" in created)) {
    throw new Error("Anchored on-chain, but could not locate the Receipt object in the transaction.");
  }
  return created.objectId;
}
