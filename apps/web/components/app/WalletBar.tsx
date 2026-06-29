"use client";
import { ConnectButton } from "@mysten/dapp-kit";

export function WalletBar() {
  return (
    <div className="flex items-center justify-end gap-3 border-b border-dashed border-white/20 px-6 py-3">
      <ConnectButton />
    </div>
  );
}
