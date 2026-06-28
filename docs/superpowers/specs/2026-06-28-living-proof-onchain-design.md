# Living Proof — Verifiable On-Chain Answer Receipts

**Project:** Cairn (proof-carrying memory for AI agents)
**Date:** 2026-06-28
**Target:** CLAY Hackathon (Code Like a Yeti, on Sui) — submission deadline June 30, 2026
**Status:** Design approved (pending written-spec review)

---

## 1. Goal

Make Cairn's core promise — *verifiable, gated AI memory* — provably real **on-chain and independently verifiable**, instead of computed and stored by the app itself. Every memory-based answer becomes a tamper-evident **Proof** object on Sui, signed by the user's own wallet, that **anyone can verify without trusting Cairn**.

## 2. Background — the credibility gap we are closing

Current state after the rebrand:

- `cairn::access` Move contract is deployed to testnet (`packageId 0xf3b4…`) with `create`, `set_access`, `is_allowed`, `anchor_receipt`. **But it is not wired into the running app** — it was exercised manually via CLI (see `deployments/testnet.json → proofTxns`).
- The app's policy is in-process (`store.getPolicy()`), the gate runs server-side in `/api/chat`, and "anchor" (`/api/anchor`) only writes a receipt blob to Walrus.
- `anchor_receipt` currently only **emits an event** — no persistent, fetchable on-chain object.

The weakness a judge can attack: *"The app computes the receipt, stores it, and declares it authorized — you're grading your own homework."* This design removes that objection.

## 3. Demo narrative

> "Teach Agent A a fact — it's captured to Walrus. Ask Agent B (a different model) — it answers and **you sign a transaction that mints a Proof on Sui**. The chain itself recomputes whether Agent B was authorized. Now revoke Agent B's access to `health` on-chain (another wallet signature) and ask again — it truthfully refuses, and the new Proof records the block. Finally, open the **public verifier**, paste the Proof ID with **no wallet**, and watch Cairn independently confirm: the on-chain digest matches the Walrus blob, the hash chain is intact, authorization recomputes correctly, and every memory blob still resolves. Don't trust Cairn — verify it."

## 4. Architecture overview

```
Wallet (dApp Kit)
  │  signs: create / set_access / anchor_receipt
  ▼
Sui testnet — cairn::access
  ├─ AccessPolicy (shared): grants table + receipt_count + chain_head
  ├─ OwnerCap (owned): authorizes set_access
  └─ Receipt (owned, Display): seq, digest, prev_digest, chain_digest, all_authorized, …
        ▲ read-only (devInspect is_allowed, getObject)
        │
  ┌─────┴───────────────┬──────────────────────┐
  │ /api/chat gate       │ Anchor flow          │ /verify/[id] (walletless)
  │ reads on-chain       │ Walrus blob+digest   │ getObject + re-derive digest
  │ policy before LLM    │ then wallet tx mints │ + chain check + is_allowed
  │                      │ Receipt              │ + Walrus re-resolve
  └──────────────────────┴──────────────────────┘
        │
     Walrus (memory blobs + receipt blobs)
```

## 5. Move contract changes (`contracts/sources/access.move`)

### 5.1 New object: `Receipt`
```
public struct Receipt has key, store {
    id: UID,
    policy: ID,
    seq: u64,
    answer_id: String,
    agent: String,
    used_namespaces: vector<String>,
    blocked_namespaces: vector<String>,
    all_authorized: bool,
    digest: vector<u8>,        // blake2b256 of the Walrus receipt blob (content binding)
    prev_digest: vector<u8>,   // chain_head before this receipt (self-contained chain proof)
    chain_digest: vector<u8>,  // blake2b256(prev_digest ‖ digest)
    walrus_blob: String,       // Walrus blob id of the full receipt JSON
    timestamp_ms: u64,
}
```

### 5.2 `AccessPolicy` additions
- `receipt_count: u64` (starts 0)
- `chain_head: vector<u8>` (starts empty vector)

`create()` initializes both.

### 5.3 `anchor_receipt` upgrade (signature change → `&mut AccessPolicy`)
1. Recompute `all_authorized` by checking `is_allowed` for every used namespace (unchanged logic).
2. `let prev = policy.chain_head;`
3. `let chain_digest = blake2b256(prev ‖ digest)` via `sui::hash::blake2b256`.
4. Create `Receipt { seq: policy.receipt_count, prev_digest: prev, chain_digest, … }`.
5. `policy.receipt_count += 1; policy.chain_head = chain_digest;`
6. `transfer::public_transfer(receipt, ctx.sender())` — the signer owns the Proof.
7. Keep emitting `ReceiptAnchored` (add `seq` + `chain_digest`).

Anyone may anchor against a shared policy (append-only); only the `OwnerCap` holder may `set_access`.

### 5.4 `Display` for `Receipt` (stretch, high value)
`init` claims a `Publisher` and registers a `Display<Receipt>`:
- `name`: `"Cairn Proof #{seq}"`
- `description`: `"Verifiable AI answer receipt — {all_authorized}"`
- `image_url` / `project_url`: static Cairn brand asset + verifier URL `…/verify/{id}`

### 5.5 `is_allowed` — unchanged; used read-only by gate + verifier via `devInspect`.

## 6. Cryptographic design (TS ↔ Move must agree)

- **Content binding — `digest`:** computed **off-chain** as `blake2b256(receiptBlobBytes)` where `receiptBlobBytes` is the exact bytes stored to Walrus (canonical JSON of the `AnswerReceipt`). Passed into `anchor_receipt`. The verifier recomputes it from the fetched Walrus blob and asserts equality with the on-chain `Receipt.digest`. This proves the on-chain proof points to exactly this memory/answer content.
- **Tamper-evidence — `chain_digest`:** computed **on-chain** as `blake2b256(prev_digest ‖ digest)`. The verifier recomputes the same from the self-contained `prev_digest` + `digest` fields and asserts equality. Reordering or omitting a receipt breaks the chain.
- **Hash agreement:** both sides use **blake2b256**. TS side uses `@noble/hashes/blake2b` (`blake2b(msg, { dkLen: 32 })`). Byte order for concatenation is fixed: `prev_digest` bytes followed by `digest` bytes, no separator. A unit test asserts the TS derivation equals a known Move-produced value (golden vector from a Move test).

## 7. App changes — wallet connect via `@mysten/dapp-kit`

New deps: `@mysten/dapp-kit`, `@tanstack/react-query`. **No Reown / project ID** (dApp Kit implements the Sui Wallet Standard natively).

- **Providers** (`apps/web/app/providers.tsx`, wrapped in `(app)/layout.tsx`): `QueryClientProvider` → `SuiClientProvider` (testnet) → `WalletProvider`.
- **`ConnectButton`** in the app sidebar/topbar.
- **Onboarding:** on connect, query the wallet's owned objects for an `OwnerCap`. If none, show **"Initialize policy"** → `create()` tx → store resulting `policyId` (+ `ownerCapId`) client-side (localStorage, keyed by address). Per-user policy.
- **Access Matrix:** grant/revoke buttons call `useSignAndExecuteTransaction` with a `set_access(cap, policy, agent, ns, allowed)` tx. Show a success toast with the tx digest + Suiscan/Sui explorer link.
- **Anchor (2-step):**
  1. `POST /api/anchor` → stores receipt JSON to Walrus → returns `{ blobId, digestHex }` (server computes the blake2b256 digest so it matches the stored bytes exactly).
  2. Client builds `anchor_receipt(policy, answer_id, agent, used, blocked, digest, walrus_blob, clock)` and signs it. On success, show the minted `Receipt` object ID + explorer link + a "Verify" link to `/verify/[id]`.
- **`lib/sui.ts`:** SuiClient (testnet), tx builders (`createPolicyTx`, `setAccessTx`, `anchorReceiptTx`), and read helpers (`findOwnerCap`, `readIsAllowed` via devInspect, `getReceipt`).

## 8. Gate stays honest (server reads the chain)

`/api/chat` accepts `{ agentId, query, policyId }`. Before generation, for each namespace the query matches, the server calls `cairn::access::is_allowed(policy, agent, ns)` via `SuiClient.devInspectTransactionBlock` (read-only, no gas, no signing). On-chain policy becomes the source of truth; blocked memory still never enters the prompt. Falls back to in-process policy when `policyId` is absent (mock-first philosophy preserved).

## 9. Public verifier `/verify/[receiptId]` (walletless, shareable)

Server route or RSC that, given a `Receipt` object id:
1. `getObject(receiptId)` → read fields.
2. Fetch the Walrus blob (`Receipt.walrus_blob`), recompute `blake2b256` → assert `== Receipt.digest` (content binding). ✅/❌
3. Recompute `blake2b256(prev_digest ‖ digest)` → assert `== Receipt.chain_digest` (chain intact). ✅/❌
4. For each `used_namespace`, `is_allowed(policy, agent, ns)` via devInspect → assert all true matches `Receipt.all_authorized`. ✅/❌
5. Re-resolve each memory blob referenced in the receipt JSON on Walrus (aggregator GET). ✅/❌
6. Render an independent green/red verdict with each check itemized + links to the on-chain object and Walrus blobs.

No wallet, no Cairn-internal state — pure public reads.

## 10. Components & boundaries

| Unit | Responsibility | Depends on |
|---|---|---|
| `contracts/sources/access.move` | On-chain policy, receipts, hash chain, Display | Sui framework |
| `apps/web/lib/sui.ts` | tx builders + read helpers (devInspect, getObject) | `@mysten/sui` |
| `apps/web/lib/digest.ts` | canonical receipt serialization + blake2b256 (shared by anchor route + verifier) | `@noble/hashes` |
| `apps/web/app/providers.tsx` | dApp Kit providers | `@mysten/dapp-kit` |
| Access Matrix / Anchor / Onboarding components | wallet-signed txns + explorer links | `lib/sui.ts`, dApp Kit hooks |
| `app/api/chat/route.ts` | gate reads on-chain policy before LLM | `lib/sui.ts` |
| `app/api/anchor/route.ts` | Walrus store + digest | `lib/digest.ts`, walrus |
| `app/verify/[id]/page.tsx` | independent verification view | `lib/sui.ts`, `lib/digest.ts`, walrus |

## 11. Testing strategy

- **Move unit tests** (`contracts/tests/access_tests.move`): anchor creates a `Receipt`; `seq`/`receipt_count` increment; `chain_digest == blake2b256(prev ‖ digest)`; `all_authorized` true (compliant) and false (after revoke). Emit a golden `chain_digest` for a known input to pin the hash.
- **TS digest test** (`apps/web/lib/__tests__/digest.test.ts`): `blake2b256` of a fixed receipt blob matches the Move golden vector byte-for-byte; chain derivation matches.
- **Existing 13 tests** remain green; gate fallback path (no `policyId`) keeps current behavior.
- **Manual/E2E:** publish to testnet, run the full demo loop with a funded wallet (capture → recall → anchor → revoke → recall → verify).

## 12. Scope (protect the June 30 deadline)

- **MVP (must ship):** Move upgrade (Receipt + chain + `anchor_receipt`), republish to testnet, dApp Kit wallet connect, anchor mints `Receipt` (wallet-signed), `/verify/[id]` full independent verification.
- **Strong-to-have:** wallet-signed `set_access` from the Access Matrix + server gate reads on-chain policy via devInspect.
- **Stretch:** `Display`/NFT metadata; create-your-own-policy onboarding flow polish.

## 13. Dependencies, risks, mitigations

- **Breaking contract change → republish.** `anchor_receipt` signature changes and new structs are added, so a fresh `sui client publish` to testnet is required (not an in-place upgrade). One-time, needs a funded testnet wallet for gas. New `packageId` → update `deployments/testnet.json`. *Mitigation:* republish early; keep the publish keypair/wallet ready.
- **TS↔Move hash mismatch.** *Mitigation:* golden-vector test pinning blake2b256 over a fixed byte layout before building the verifier.
- **Demo needs testnet SUI.** *Mitigation:* faucet the demo wallet ahead of recording.
- **Wallet-connect UI scope.** *Mitigation:* MVP boundary above; dApp Kit `ConnectButton` minimizes custom UI.
- **devInspect read cost/latency in the gate.** *Mitigation:* one devInspect per matched namespace; cache per request; fallback to mock policy when offline.

## 14. Out of scope (YAGNI)

Time-boxed/expiring grants, delegated multi-party access, an aggregate audit registry/Merkle root, payments/staking, mainnet deploy. (Possible future work; not needed to win the demo.)
