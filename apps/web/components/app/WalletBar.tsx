"use client";

import { useEffect, useState } from "react";
import { ConnectButton, useCurrentAccount, useSignAndExecuteTransaction } from "@mysten/dapp-kit";
import { createPolicyTx, findOwnerCap } from "@/lib/sui";
import { Badge } from "@/components/ui/Badge";

export function WalletBar() {
  const account = useCurrentAccount();
  const { mutateAsync: signAndExecute } = useSignAndExecuteTransaction();
  const [policy, setPolicy] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!account) { setPolicy(null); return; }
    findOwnerCap(account.address).then((r) => setPolicy(r?.policy ?? null));
  }, [account]);

  async function init() {
    setBusy(true);
    try {
      await signAndExecute({ transaction: createPolicyTx() });
      if (account) {
        const r = await findOwnerCap(account.address);
        setPolicy(r?.policy ?? null);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center justify-end gap-3 border-b border-dashed border-white/20 px-6 py-3">
      {account && policy && <Badge variant="success">policy ready</Badge>}
      {account && !policy && (
        <button onClick={() => void init()} disabled={busy} className="text-xs text-accent underline disabled:opacity-50">
          {busy ? "initializing…" : "Initialize policy"}
        </button>
      )}
      <ConnectButton />
    </div>
  );
}
