// Reads on-chain identifiers from public env with a fallback to the last
// known testnet deployment. Update deployments/testnet.json after republish
// (Task 7) and set NEXT_PUBLIC_CAIRN_* in .env.local for production builds.
import deployment from "../../../deployments/testnet.json";

const SUI_CLOCK = "0x6"; // shared Clock object id (fixed on every Sui network)

export const CAIRN = {
  network: (process.env.NEXT_PUBLIC_CAIRN_NETWORK ?? "testnet") as
    | "testnet"
    | "mainnet"
    | "devnet",
  packageId: process.env.NEXT_PUBLIC_CAIRN_PACKAGE_ID ?? deployment.packageId,
  module: "access",
  policyId: process.env.NEXT_PUBLIC_CAIRN_POLICY_ID ?? deployment.accessPolicy,
  clockId: SUI_CLOCK,
};

export const EXPLORER_TX = (digest: string) =>
  `https://suiscan.xyz/${CAIRN.network}/tx/${digest}`;
export const EXPLORER_OBJ = (id: string) =>
  `https://suiscan.xyz/${CAIRN.network}/object/${id}`;
