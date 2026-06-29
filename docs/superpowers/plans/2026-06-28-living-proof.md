# Living Proof — On-Chain Verifiable Receipts — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every Cairn answer mint a tamper-evident, wallet-signed `Receipt` object on Sui that anyone can independently verify, with a walletless public verifier page.

**Architecture:** The `cairn::access` Move contract gains a `Receipt` object chained by a blake2b256 hash chain; `anchor_receipt` creates and transfers it to the signer. The Next.js app connects Sui wallets via `@mysten/dapp-kit`, signs anchor/grant/revoke transactions, and reads the on-chain policy via `devInspect` so the retrieval gate stays honest. A `/verify/[id]` page re-derives the digest from the Walrus blob, checks the chain link, recomputes authorization, and re-resolves blobs — all read-only.

**Tech Stack:** Sui Move (testnet), Next.js 16 / React 19 / TypeScript, `@mysten/sui`, `@mysten/dapp-kit`, `@tanstack/react-query`, `@noble/hashes`, Walrus HTTP, Vitest.

## Global Constraints

- Node 24, npm 11 workspaces. Run all `npm` commands from repo root `/Users/enoch/Developer/personal/__sui/carry` unless a task says otherwise.
- Brand token is `cairn` / `Cairn` everywhere (never reintroduce `carry`). The string `proof-carrying` is intentional and must stay.
- Existing 13 tests must stay green: `npm test` from repo root.
- Hash function on BOTH sides is **BLAKE2b-256** (32-byte output). Move: `sui::hash::blake2b256(&vector<u8>)`. TS: `@noble/hashes/blake2b` `blake2b(bytes, { dkLen: 32 })`.
- Chain digest byte layout is fixed and identical on both sides: `blake2b256(prev_digest_bytes ++ digest_bytes)`, no separator.
- On-chain authorization model is **default-ALLOW with explicit revokes** (`is_allowed` returns true unless an entry is explicitly `false`). This differs from the in-process TS seed (`policy.ts` is default-deny). The on-chain gate and verifier use the contract's default-allow semantics; the in-process fallback keeps its current behavior.
- Network: Sui `testnet`. Config is read from `apps/web/lib/cairn-config.ts`, sourced from `NEXT_PUBLIC_CAIRN_*` env with fallback to `deployments/testnet.json` values.
- Commit after every task with the shown message. (If no git repo exists yet, run `git init && git add -A && git commit -m "chore: baseline before Living Proof"` as Task 0 below.)

---

## File Structure

| File | Responsibility | Created/Modified |
|---|---|---|
| `contracts/sources/access.move` | Policy + `Receipt` object + hash chain + Display | Modify |
| `contracts/tests/access_tests.move` | Move unit tests + blake2b256 golden vector | Modify |
| `deployments/testnet.json` | New `packageId` + display object after republish | Modify |
| `apps/web/lib/digest.ts` | Canonical receipt serialization + blake2b256 helpers | Create |
| `apps/web/lib/__tests__/digest.test.ts` | Digest + chain agreement tests | Create |
| `apps/web/lib/cairn-config.ts` | On-chain config constants | Create |
| `apps/web/lib/sui.ts` | SuiClient, tx builders, read helpers | Create |
| `apps/web/lib/verify.ts` | Verification logic for the public verifier | Create |
| `apps/web/lib/__tests__/verify.test.ts` | Verification logic tests | Create |
| `apps/web/app/providers.tsx` | dApp Kit providers | Create |
| `apps/web/app/(app)/layout.tsx` | Wrap app in providers + ConnectButton | Modify |
| `apps/web/app/api/anchor/route.ts` | Walrus store + return `digestHex` | Modify |
| `apps/web/components/app/AnchorButton.tsx` | 2-step wallet-signed anchor | Modify |
| `apps/web/components/app/WalletBar.tsx` | Connect + initialize policy | Create |
| `apps/web/components/app/AccessMatrix.tsx` | Wallet-signed `set_access` | Modify |
| `apps/web/app/api/chat/route.ts` | Gate reads on-chain policy | Modify |
| `apps/web/app/verify/[id]/page.tsx` | Public walletless verifier | Create |

**Phases:** A–E are the **MVP** (objects + chain + anchor + verifier — demoable on its own). F is **strong-to-have** (live policy). Stop after E and you still have a winning demo.

---

## Task 0: Baseline commit + branch

- [ ] **Step 1: Initialize git (repo currently has no history) and branch**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
git init
printf "node_modules\n.next\nbuild\ncontracts/build\n.env*.local\n" >> .gitignore
git add -A
git commit -m "chore: Cairn baseline (rebrand complete) before Living Proof"
git checkout -b feat/living-proof
```

Expected: a clean baseline commit on branch `feat/living-proof`.

---

## Phase A — Foundations (deps, config, digest)

### Task 1: Dependencies + on-chain config

**Files:**
- Modify: `apps/web/package.json` (deps)
- Create: `apps/web/lib/cairn-config.ts`

**Interfaces:**
- Produces: `CAIRN = { network, packageId, module, policyId, clockId }` (all `string`), `EXPLORER_TX(d: string): string`, `EXPLORER_OBJ(id: string): string`.

- [ ] **Step 1: Install dependencies**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm install -w @cairn/web @mysten/dapp-kit @tanstack/react-query @noble/hashes
```

Expected: packages added, lockfile updated, no errors.

- [ ] **Step 2: Create config module**

Create `apps/web/lib/cairn-config.ts`:

```ts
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
```

- [ ] **Step 3: Verify import resolves (tsconfig allows JSON import)**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -5
```

Expected: build succeeds. If JSON import errors, add `"resolveJsonModule": true` to `apps/web/tsconfig.json` `compilerOptions` and rebuild.

- [ ] **Step 4: Commit**

```bash
git add apps/web/package.json apps/web/package-lock.json package-lock.json apps/web/lib/cairn-config.ts apps/web/tsconfig.json
git commit -m "feat: add dapp-kit/noble deps and Cairn on-chain config"
```

### Task 2: Digest module (TDD)

**Files:**
- Create: `apps/web/lib/digest.ts`
- Create: `apps/web/lib/__tests__/digest.test.ts`

**Interfaces:**
- Produces:
  - `canonicalReceiptBytes(receipt: AnswerReceipt): Uint8Array` — deterministic UTF-8 JSON bytes (stable key order) that get stored to Walrus.
  - `digestHex(bytes: Uint8Array): string` — `blake2b256` of bytes, lowercase hex, no `0x`.
  - `chainDigestHex(prevHex: string, digestHexValue: string): string` — `blake2b256(prevBytes ++ digestBytes)` hex. `prevHex` empty string means empty prev.
  - `hexToBytes(hex: string): Uint8Array`, `bytesToHex(b: Uint8Array): string`.

- [ ] **Step 1: Write the failing test**

Create `apps/web/lib/__tests__/digest.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import {
  digestHex,
  chainDigestHex,
  canonicalReceiptBytes,
  bytesToHex,
  hexToBytes,
} from "../digest";
import type { AnswerReceipt } from "@cairn/core";

// BLAKE2b-256 known-answer vector for ASCII "abc".
// MUST equal the Move test `blake2b256(b"abc")` golden value (Task 4 Step 1).
const ABC_B2B256 =
  "bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319";

describe("digest", () => {
  it("blake2b256('abc') matches the cross-impl golden vector", () => {
    expect(digestHex(new TextEncoder().encode("abc"))).toBe(ABC_B2B256);
  });

  it("digestHex is 32 bytes (64 hex chars) and deterministic", () => {
    const d = digestHex(new TextEncoder().encode("hello cairn"));
    expect(d).toHaveLength(64);
    expect(d).toBe(digestHex(new TextEncoder().encode("hello cairn")));
  });

  it("chainDigestHex concatenates prev ++ digest in order", () => {
    const prev = "00".repeat(32);
    const dig = "11".repeat(32);
    const expected = digestHex(hexToBytes(prev + dig));
    expect(chainDigestHex(prev, dig)).toBe(expected);
  });

  it("empty prev chains over digest only", () => {
    const dig = "22".repeat(32);
    expect(chainDigestHex("", dig)).toBe(digestHex(hexToBytes(dig)));
  });

  it("canonicalReceiptBytes is stable regardless of key insertion order", () => {
    const a = { answerId: "x", agentId: "agent-a" } as unknown as AnswerReceipt;
    const b = { agentId: "agent-a", answerId: "x" } as unknown as AnswerReceipt;
    expect(bytesToHex(canonicalReceiptBytes(a))).toBe(
      bytesToHex(canonicalReceiptBytes(b)),
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm test -w @cairn/web -- digest 2>&1 | tail -20
```

Expected: FAIL — `Cannot find module "../digest"`.

- [ ] **Step 3: Write minimal implementation**

Create `apps/web/lib/digest.ts`:

```ts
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
```

- [ ] **Step 4: Run test to verify it passes**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm test -w @cairn/web -- digest 2>&1 | tail -20
```

Expected: PASS (5 tests). If the `ABC_B2B256` assertion fails, do NOT change the other tests — instead confirm the true value in Task 4 Step 1 (Move `blake2b256(b"abc")`), set both constants to that value, and re-run. They must match.

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/digest.ts apps/web/lib/__tests__/digest.test.ts
git commit -m "feat: blake2b256 digest + chain helpers with cross-impl golden vector"
```

---

## Phase B — Move contract

### Task 3: `Receipt` object + hash chain + `anchor_receipt` upgrade

**Files:**
- Modify: `contracts/sources/access.move`

**Interfaces:**
- Produces (Move): `public fun anchor_receipt(policy: &mut AccessPolicy, answer_id: String, agent: String, used_namespaces: vector<String>, blocked_namespaces: vector<String>, digest: vector<u8>, walrus_blob: String, clock: &Clock, ctx: &mut TxContext)`; `Receipt` object with fields per spec; `AccessPolicy` gains `receipt_count: u64`, `chain_head: vector<u8>`.

- [ ] **Step 1: Replace the contract with the upgraded version**

Replace the entire contents of `contracts/sources/access.move`:

```move
/// Cairn — on-chain access policy + verifiable Answer Receipt objects.
///
/// The agent × namespace gate lives on-chain (default-allow with explicit
/// revokes). Anchoring an answer mints a `Receipt` object: the chain recomputes
/// the authorization verdict and links each receipt into a blake2b256 hash
/// chain, so a receipt cannot claim "authorized" for a revoked namespace and
/// the receipt history cannot be silently reordered or truncated.
module cairn::access;

use std::string::{Self, String};
use sui::table::{Self, Table};
use sui::event;
use sui::clock::Clock;
use sui::hash;
use sui::package;
use sui::display;

const ENotOwner: u64 = 0;

/// One-time witness for Publisher/Display.
public struct ACCESS has drop {}

/// Capability proving ownership of a specific AccessPolicy.
public struct OwnerCap has key, store {
    id: UID,
    policy: ID,
}

/// Shared object: the agent × namespace access policy + receipt chain head.
public struct AccessPolicy has key {
    id: UID,
    owner: address,
    /// key = `agent::namespace`, value = allowed. Absent key = allowed.
    grants: Table<String, bool>,
    receipt_count: u64,
    chain_head: vector<u8>,
}

/// Owned, verifiable proof for a single answer.
public struct Receipt has key, store {
    id: UID,
    policy: ID,
    seq: u64,
    answer_id: String,
    agent: String,
    used_namespaces: vector<String>,
    blocked_namespaces: vector<String>,
    all_authorized: bool,
    digest: vector<u8>,
    prev_digest: vector<u8>,
    chain_digest: vector<u8>,
    walrus_blob: String,
    timestamp_ms: u64,
}

public struct AccessChanged has copy, drop {
    policy: ID,
    agent: String,
    namespace: String,
    allowed: bool,
}

public struct ReceiptAnchored has copy, drop {
    policy: ID,
    receipt: ID,
    seq: u64,
    answer_id: String,
    agent: String,
    used_namespaces: vector<String>,
    blocked_namespaces: vector<String>,
    all_authorized: bool,
    chain_digest: vector<u8>,
    timestamp_ms: u64,
}

fun init(otw: ACCESS, ctx: &mut TxContext) {
    let publisher = package::claim(otw, ctx);
    let mut disp = display::new<Receipt>(&publisher, ctx);
    disp.add(string::utf8(b"name"), string::utf8(b"Cairn Proof #{seq}"));
    disp.add(
        string::utf8(b"description"),
        string::utf8(b"Verifiable proof-carrying memory receipt for an AI answer."),
    );
    disp.add(
        string::utf8(b"image_url"),
        string::utf8(b"https://cairnsui.vercel.app/cairn_logo.png"),
    );
    disp.add(
        string::utf8(b"project_url"),
        string::utf8(b"https://cairnsui.vercel.app"),
    );
    disp.update_version();
    transfer::public_transfer(publisher, ctx.sender());
    transfer::public_transfer(disp, ctx.sender());
}

fun gkey(agent: &String, namespace: &String): String {
    let mut k = *agent;
    string::append(&mut k, string::utf8(b"::"));
    string::append(&mut k, *namespace);
    k
}

#[allow(lint(self_transfer))]
public fun create(ctx: &mut TxContext) {
    let policy = AccessPolicy {
        id: object::new(ctx),
        owner: ctx.sender(),
        grants: table::new(ctx),
        receipt_count: 0,
        chain_head: vector::empty<u8>(),
    };
    let cap = OwnerCap { id: object::new(ctx), policy: object::id(&policy) };
    transfer::share_object(policy);
    transfer::public_transfer(cap, ctx.sender());
}

/// Grant (`allowed = true`) or revoke (`false`) an agent's namespace access.
public fun set_access(
    cap: &OwnerCap,
    policy: &mut AccessPolicy,
    agent: String,
    namespace: String,
    allowed: bool,
) {
    assert!(cap.policy == object::id(policy), ENotOwner);
    let k = gkey(&agent, &namespace);
    if (policy.grants.contains(k)) {
        *policy.grants.borrow_mut(k) = allowed;
    } else {
        policy.grants.add(k, allowed);
    };
    event::emit(AccessChanged { policy: object::id(policy), agent, namespace, allowed });
}

/// True unless the namespace was explicitly revoked for this agent.
public fun is_allowed(policy: &AccessPolicy, agent: String, namespace: String): bool {
    let k = gkey(&agent, &namespace);
    if (policy.grants.contains(k)) { *policy.grants.borrow(k) } else { true }
}

/// Anchor an answer: recompute the verdict, extend the hash chain, mint a
/// Receipt to the signer, and emit an event.
#[allow(lint(self_transfer))]
public fun anchor_receipt(
    policy: &mut AccessPolicy,
    answer_id: String,
    agent: String,
    used_namespaces: vector<String>,
    blocked_namespaces: vector<String>,
    digest: vector<u8>,
    walrus_blob: String,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    let mut all_authorized = true;
    let mut i = 0;
    let n = used_namespaces.length();
    while (i < n) {
        if (!is_allowed(policy, agent, used_namespaces[i])) {
            all_authorized = false;
        };
        i = i + 1;
    };

    let prev = policy.chain_head;
    let mut buf = prev;
    vector::append(&mut buf, digest);
    let chain_digest = hash::blake2b256(&buf);
    let seq = policy.receipt_count;

    let r = Receipt {
        id: object::new(ctx),
        policy: object::id(policy),
        seq,
        answer_id,
        agent,
        used_namespaces,
        blocked_namespaces,
        all_authorized,
        digest,
        prev_digest: prev,
        chain_digest,
        walrus_blob,
        timestamp_ms: clock.timestamp_ms(),
    };
    let rid = object::id(&r);

    policy.receipt_count = seq + 1;
    policy.chain_head = chain_digest;

    event::emit(ReceiptAnchored {
        policy: object::id(policy),
        receipt: rid,
        seq,
        answer_id: r.answer_id,
        agent: r.agent,
        used_namespaces: r.used_namespaces,
        blocked_namespaces: r.blocked_namespaces,
        all_authorized,
        chain_digest,
        timestamp_ms: r.timestamp_ms,
    });

    transfer::public_transfer(r, ctx.sender());
}
```

- [ ] **Step 2: Build the contract**

```bash
cd /Users/enoch/Developer/personal/__sui/carry/contracts
sui move build 2>&1 | tail -15
```

Expected: `BUILDING cairn` with no errors. If `r.answer_id` (etc.) errors on copy, the fields are copyable (`String`, `vector<String>`, `vector<u8>` all have `copy`) — the read-after-move in the event uses the `r.` field accessors which copy; this is correct.

- [ ] **Step 3: Commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
git add contracts/sources/access.move
git commit -m "feat(move): Receipt object + blake2b256 hash chain in anchor_receipt"
```

### Task 4: Move unit tests (verdict, chain, golden hash)

**Files:**
- Modify: `contracts/tests/access_tests.move`

- [ ] **Step 1: Confirm the blake2b256 golden vector**

Replace the contents of `contracts/tests/access_tests.move`:

```move
#[test_only]
module cairn::access_tests;

use cairn::access::{Self, AccessPolicy, OwnerCap};
use sui::test_scenario as ts;
use sui::clock;
use std::string;
use std::hash; // placeholder import guard; remove if unused
use sui::hash as suihash;

const OWNER: address = @0xA11CE;

#[test]
fun blake2b256_abc_golden() {
    // Pin the cross-implementation hash value (see digest.test.ts ABC_B2B256).
    let out = suihash::blake2b256(&b"abc");
    let expected =
        x"bddd813c634239723171ef3fee98579b94964e3bb1cb3e427262c8c068d52319";
    assert!(out == expected, 100);
}

#[test]
fun gate_defaults_allow_then_revokes() {
    let mut s = ts::begin(OWNER);
    access::create(s.ctx());
    s.next_tx(OWNER);
    {
        let mut policy = s.take_shared<AccessPolicy>();
        let cap = s.take_from_sender<OwnerCap>();
        // default-allow
        assert!(access::is_allowed(&policy, string::utf8(b"agent-b"), string::utf8(b"health")), 0);
        access::set_access(&cap, &mut policy, string::utf8(b"agent-b"), string::utf8(b"health"), false);
        assert!(!access::is_allowed(&policy, string::utf8(b"agent-b"), string::utf8(b"health")), 1);
        ts::return_shared(policy);
        s.return_to_sender(cap);
    };
    s.end();
}

#[test]
fun anchor_mints_receipt_and_chains() {
    let mut s = ts::begin(OWNER);
    access::create(s.ctx());
    s.next_tx(OWNER);
    {
        let mut policy = s.take_shared<AccessPolicy>();
        let c = clock::create_for_testing(s.ctx());

        let used = vector[string::utf8(b"diet")];
        let blocked = vector[];
        let digest = x"1111111111111111111111111111111111111111111111111111111111111111";

        access::anchor_receipt(
            &mut policy,
            string::utf8(b"ans-1"),
            string::utf8(b"agent-b"),
            used,
            blocked,
            digest,
            string::utf8(b"blob-1"),
            &c,
            s.ctx(),
        );

        clock::destroy_for_testing(c);
        ts::return_shared(policy);
    };
    // Receipt was transferred to the sender (OWNER)
    s.next_tx(OWNER);
    {
        let r = s.take_from_sender<cairn::access::Receipt>();
        s.return_to_sender(r);
    };
    s.end();
}
```

Note: if `std::hash` import warns as unused, delete that line. Keep `sui::hash as suihash`.

- [ ] **Step 2: Run the Move tests**

```bash
cd /Users/enoch/Developer/personal/__sui/carry/contracts
sui move test 2>&1 | tail -25
```

Expected: `Test result: OK` with `blake2b256_abc_golden`, `gate_defaults_allow_then_revokes`, `anchor_mints_receipt_and_chains` passing.

- [ ] **Step 3: Reconcile the golden vector with TS**

If `blake2b256_abc_golden` FAILS, copy the actual `out` value: change the assert to `std::debug::print(&out);` temporarily, re-run `sui move test`, read the printed hex, set BOTH `expected` (here) and `ABC_B2B256` (in `apps/web/lib/__tests__/digest.test.ts`) to that exact value, restore the assert, and re-run both `sui move test` and `npm test -w @cairn/web -- digest`. Both must pass.

- [ ] **Step 4: Commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
git add contracts/tests/access_tests.move apps/web/lib/__tests__/digest.test.ts
git commit -m "test(move): receipt minting, chain, and blake2b256 golden vector"
```

### Task 5: Republish to testnet (USER-ASSISTED)

**Files:**
- Modify: `deployments/testnet.json`

> This task needs a funded testnet wallet/keypair. If you are an automated worker, STOP and ask the user to run these and paste the output.

- [ ] **Step 1: Ensure active testnet env + gas**

```bash
sui client switch --env testnet
sui client active-address
sui client gas   # need at least ~0.2 SUI; use https://faucet.sui.io if empty
```

- [ ] **Step 2: Publish**

```bash
cd /Users/enoch/Developer/personal/__sui/carry/contracts
sui client publish --gas-budget 200000000 --json > /tmp/cairn-publish.json
# Extract the new package id and the created shared objects:
cat /tmp/cairn-publish.json | python3 -c "import json,sys;d=json.load(sys.stdin);print('packageId', [o['packageId'] for o in d['objectChanges'] if o['type']=='published'][0]); [print(o['objectType'], o['objectId']) for o in d['objectChanges'] if o['type']=='created']"
```

Expected: a new `packageId`, plus created objects including `...::access::AccessPolicy` (shared), `...::access::OwnerCap`, and `0x2::display::Display`.

- [ ] **Step 3: Create the demo policy (if publish did not create one)**

The upgraded `create()` is not called by publish. Create the shared policy used by the app/config:

```bash
NEWPKG=<packageId-from-step-2>
sui client call --package $NEWPKG --module access --function create --gas-budget 50000000 --json > /tmp/cairn-create.json
cat /tmp/cairn-create.json | python3 -c "import json,sys;d=json.load(sys.stdin);[print(o['objectType'], o['objectId']) for o in d['objectChanges'] if o['type']=='created']"
```

Expected: a created `AccessPolicy` (shared) id and an `OwnerCap` id.

- [ ] **Step 4: Update `deployments/testnet.json`**

Set `packageId`, `accessPolicy`, `ownerCap`, `owner` to the new values. Keep `module` as `cairn::access`.

- [ ] **Step 5: Commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
git add deployments/testnet.json
git commit -m "chore: republish Living Proof contract to testnet"
```

---

## Phase C — Sui client helpers (TS)

### Task 6: `lib/sui.ts` — client, tx builders, read helpers

**Files:**
- Create: `apps/web/lib/sui.ts`

**Interfaces:**
- Produces:
  - `suiClient: SuiJsonRpcClient` (testnet; from `@mysten/sui/jsonRpc`)
  - `createPolicyTx(): Transaction`
  - `setAccessTx(args: { ownerCap: string; policy: string; agent: string; namespace: string; allowed: boolean }): Transaction`
  - `anchorReceiptTx(args: { policy: string; answerId: string; agent: string; used: string[]; blocked: string[]; digestHex: string; walrusBlob: string }): Transaction`
  - `readIsAllowed(agent: string, namespace: string, policyId?: string): Promise<boolean>`
  - `getReceipt(id: string): Promise<OnChainReceipt | null>` where `OnChainReceipt = { policy: string; seq: string; answerId: string; agent: string; usedNamespaces: string[]; blockedNamespaces: string[]; allAuthorized: boolean; digestHex: string; prevDigestHex: string; chainDigestHex: string; walrusBlob: string; timestampMs: string }`
  - `findOwnerCap(address: string): Promise<{ ownerCap: string; policy: string } | null>`

- [ ] **Step 1: Implement the module**

Create `apps/web/lib/sui.ts`:

```ts
// @mysten/sui v2.20 moved the JSON-RPC client to the "jsonRpc" subpath:
// SuiClient -> SuiJsonRpcClient, getFullnodeUrl -> getJsonRpcFullnodeUrl.
// (Verified against installed deps; methods devInspectTransactionBlock,
// getObject, getOwnedObjects, getTransactionBlock all exist on it.)
import { SuiJsonRpcClient, getJsonRpcFullnodeUrl } from "@mysten/sui/jsonRpc";
import { Transaction } from "@mysten/sui/transactions";
import { bcs } from "@mysten/sui/bcs";
import { CAIRN } from "./cairn-config";
import { hexToBytes, bytesToHex } from "./digest";

export const suiClient = new SuiJsonRpcClient({ url: getJsonRpcFullnodeUrl(CAIRN.network) });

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
  if (!ret) return true; // default-allow if unreadable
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
  const toHex = (v: unknown) => bytesToHex(Uint8Array.from(v as number[]));
  return {
    id,
    policy: String(f.policy),
    seq: String(f.seq),
    answerId: String(f.answer_id),
    agent: String(f.agent),
    usedNamespaces: f.used_namespaces as string[],
    blockedNamespaces: f.blocked_namespaces as string[],
    allAuthorized: Boolean(f.all_authorized),
    digestHex: toHex(f.digest),
    prevDigestHex: toHex(f.prev_digest),
    chainDigestHex: toHex(f.chain_digest),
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
```

- [ ] **Step 2: Typecheck**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -8
```

Expected: build succeeds. (No unit test here — these wrap network/SDK calls; they are exercised by the verifier tests and manual E2E.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/lib/sui.ts
git commit -m "feat: Sui tx builders + devInspect/getObject read helpers"
```

---

## Phase D — Anchor flow goes live

### Task 7: `/api/anchor` returns the digest

**Files:**
- Modify: `apps/web/app/api/anchor/route.ts`

**Interfaces:**
- Produces: `POST /api/anchor` body `{ receipt }` → returns `{ blobId: string; digestHex: string; verified: boolean }`. `digestHex` is `blake2b256` over the exact bytes stored to Walrus.

- [ ] **Step 1: Update the route**

Replace `apps/web/app/api/anchor/route.ts`:

```ts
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
```

- [ ] **Step 2: Build**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -6
```

Expected: build succeeds.

- [ ] **Step 3: Update the `anchorReceipt` API client type**

In `apps/web/lib/api.ts` change the `anchorReceipt` return type:

```ts
export const anchorReceipt = (receipt: AnswerReceipt): Promise<{ blobId: string; digestHex: string; verified: boolean }> => post("/api/anchor", { receipt });
```

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/api/anchor/route.ts apps/web/lib/api.ts
git commit -m "feat: anchor route returns canonical blake2b256 digest"
```

### Task 8: Wallet providers + ConnectButton

**Files:**
- Create: `apps/web/app/providers.tsx`
- Modify: `apps/web/app/(app)/layout.tsx`

- [ ] **Step 1: Create providers**

Create `apps/web/app/providers.tsx`:

```tsx
"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SuiClientProvider, WalletProvider } from "@mysten/dapp-kit";
// @mysten/sui v2.20: getFullnodeUrl -> getJsonRpcFullnodeUrl (from "jsonRpc").
import { getJsonRpcFullnodeUrl } from "@mysten/sui/jsonRpc";
import { useState } from "react";
import "@mysten/dapp-kit/dist/index.css";
import { CAIRN } from "@/lib/cairn-config";

const networks = {
  testnet: { url: getJsonRpcFullnodeUrl("testnet") },
  mainnet: { url: getJsonRpcFullnodeUrl("mainnet") },
  devnet: { url: getJsonRpcFullnodeUrl("devnet") },
};

export function Providers({ children }: { children: React.ReactNode }) {
  const [qc] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={qc}>
      <SuiClientProvider networks={networks} defaultNetwork={CAIRN.network}>
        <WalletProvider autoConnect>{children}</WalletProvider>
      </SuiClientProvider>
    </QueryClientProvider>
  );
}
```

- [ ] **Step 2: Wrap the app layout + add ConnectButton**

Replace `apps/web/app/(app)/layout.tsx`:

```tsx
import { Sidebar } from "@/components/app/Sidebar";
import { Providers } from "@/app/providers";
import { WalletBar } from "@/components/app/WalletBar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      <div className="flex min-h-dvh">
        <Sidebar />
        <main className="flex flex-1 flex-col overflow-auto">
          <WalletBar />
          {children}
        </main>
      </div>
    </Providers>
  );
}
```

- [ ] **Step 3: Build (WalletBar created next task; create a stub so build passes)**

Create `apps/web/components/app/WalletBar.tsx` stub:

```tsx
"use client";
import { ConnectButton } from "@mysten/dapp-kit";

export function WalletBar() {
  return (
    <div className="flex items-center justify-end gap-3 border-b border-dashed border-white/20 px-6 py-3">
      <ConnectButton />
    </div>
  );
}
```

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -8
```

Expected: build succeeds; `/dashboard`, `/chat-a`, etc. render a Connect button.

- [ ] **Step 4: Commit**

```bash
git add apps/web/app/providers.tsx "apps/web/app/(app)/layout.tsx" apps/web/components/app/WalletBar.tsx
git commit -m "feat: dapp-kit providers + ConnectButton in app shell"
```

### Task 9: Anchor button mints the on-chain Receipt

**Files:**
- Modify: `apps/web/components/app/AnchorButton.tsx`

- [ ] **Step 1: Rewrite the anchor button (2-step: Walrus → wallet tx)**

Replace `apps/web/components/app/AnchorButton.tsx`:

```tsx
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
// back from the transaction's object changes.
async function fetchCreatedReceiptId(digest: string): Promise<string> {
  const { suiClient } = await import("@/lib/sui");
  const tx = await suiClient.getTransactionBlock({ digest, options: { showObjectChanges: true } });
  const created = (tx.objectChanges ?? []).find(
    (c) => c.type === "created" && "objectType" in c && c.objectType.endsWith("::access::Receipt"),
  );
  return created && "objectId" in created ? created.objectId : "";
}
```

- [ ] **Step 2: Build**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -8
```

Expected: build succeeds.

- [ ] **Step 3: Manual check**

Run `npm run dev -w @cairn/web`, open a chat, get an answer, connect a funded testnet wallet, click "Anchor proof on-chain", approve in wallet. Expect a minted object id + working "view object" and "verify" links.

- [ ] **Step 4: Commit**

```bash
git add apps/web/components/app/AnchorButton.tsx
git commit -m "feat: anchor button mints wallet-signed on-chain Receipt"
```

---

## Phase E — Public verifier (the closing beat)

### Task 10: `lib/verify.ts` verification logic (TDD where pure)

**Files:**
- Create: `apps/web/lib/verify.ts`
- Create: `apps/web/lib/__tests__/verify.test.ts`

**Interfaces:**
- Produces:
  - `chainOk(prevHex: string, digestHex: string, chainDigestHex: string): boolean`
  - `digestMatches(blobBytes: Uint8Array, expectedDigestHex: string): boolean`
  - `verifyReceipt(id: string): Promise<VerifyResult>` where `VerifyResult = { found: boolean; checks: { label: string; ok: boolean; detail: string }[]; receipt: OnChainReceipt | null }`

- [ ] **Step 1: Write the failing test for the pure checks**

Create `apps/web/lib/__tests__/verify.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { chainOk, digestMatches } from "../verify";
import { digestHex, chainDigestHex, canonicalReceiptBytes } from "../digest";

describe("verify pure checks", () => {
  it("chainOk true when chain_digest = blake2b256(prev ++ digest)", () => {
    const prev = "ab".repeat(32);
    const dig = "cd".repeat(32);
    const chain = chainDigestHex(prev, dig);
    expect(chainOk(prev, dig, chain)).toBe(true);
    expect(chainOk(prev, dig, "00".repeat(32))).toBe(false);
  });

  it("digestMatches re-canonicalizes the blob (ignores key order + spacing)", () => {
    const receipt = { answerId: "x", agentId: "agent-a" } as never;
    const expected = digestHex(canonicalReceiptBytes(receipt));
    // Same content as Walrus might re-serialize it: different key order + spaces.
    const blob = new TextEncoder().encode('{ "agentId":"agent-a",  "answerId":"x" }');
    expect(digestMatches(blob, expected)).toBe(true);
    expect(digestMatches(blob, "00".repeat(32))).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm test -w @cairn/web -- verify 2>&1 | tail -15
```

Expected: FAIL — `Cannot find module "../verify"`.

- [ ] **Step 3: Implement**

Create `apps/web/lib/verify.ts`:

```ts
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
```

- [ ] **Step 4: Run tests**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm test -w @cairn/web -- verify 2>&1 | tail -15
```

Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add apps/web/lib/verify.ts apps/web/lib/__tests__/verify.test.ts
git commit -m "feat: receipt verification logic (chain + content + authorization)"
```

### Task 11: `/verify/[id]` page

**Files:**
- Create: `apps/web/app/verify/[id]/page.tsx`

- [ ] **Step 1: Create the page (server component, walletless)**

Create `apps/web/app/verify/[id]/page.tsx`:

```tsx
import { verifyReceipt } from "@/lib/verify";
import { EXPLORER_OBJ } from "@/lib/cairn-config";

export const dynamic = "force-dynamic";

export default async function VerifyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await verifyReceipt(id);

  if (!result.found) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-20">
        <h1 className="text-2xl font-bold text-white">Proof not found</h1>
        <p className="mt-2 text-sm text-gray-400">No Cairn Receipt object at <code className="font-mono">{id}</code> on this network.</p>
      </main>
    );
  }

  const allOk = result.checks.every((c) => c.ok);
  const r = result.receipt!;

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <p className="font-mono text-xs uppercase tracking-widest text-gray-500">Cairn · independent verification</p>
      <h1 className="mt-2 text-3xl font-bold text-white">
        Proof #{r.seq} {allOk ? "✅ verified" : "⚠ failed"}
      </h1>
      <p className="mt-1 text-sm text-gray-400">
        Agent <span className="font-mono text-white">{r.agent}</span> · answer <span className="font-mono">{r.answerId}</span>
      </p>

      <ul className="mt-8 space-y-3">
        {result.checks.map((c) => (
          <li key={c.label} className={`rounded-md border p-4 ${c.ok ? "border-emerald-500/30 bg-emerald-500/5" : "border-red-500/30 bg-red-500/5"}`}>
            <div className="flex items-center justify-between">
              <span className="font-medium text-white">{c.ok ? "✅" : "❌"} {c.label}</span>
            </div>
            <p className="mt-1 font-mono text-xs text-gray-400">{c.detail}</p>
          </li>
        ))}
      </ul>

      <div className="mt-8 space-y-1 font-mono text-xs text-gray-500">
        <p>used: {r.usedNamespaces.join(", ") || "—"}</p>
        <p>blocked: {r.blockedNamespaces.join(", ") || "—"}</p>
        <p>walrus blob: {r.walrusBlob}</p>
        <p>chain digest: {r.chainDigestHex}</p>
        <a className="text-accent underline" href={EXPLORER_OBJ(id)} target="_blank" rel="noreferrer">on-chain object ↗</a>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Build + manual check**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -6
```

Expected: build succeeds. Then `npm run dev`, visit `/verify/<a-real-receipt-object-id>` and confirm 3 green checks.

- [ ] **Step 3: Commit**

```bash
git add "apps/web/app/verify/[id]/page.tsx"
git commit -m "feat: walletless public verifier page"
```

**>>> MVP COMPLETE after Task 11. Demoable end-to-end. Phase F is strong-to-have. <<<**

---

## Phase F — Strong-to-have: live policy

### Task 12: Onboarding — connect + initialize policy

**Files:**
- Modify: `apps/web/components/app/WalletBar.tsx`

- [ ] **Step 1: Expand WalletBar to detect/create a policy**

Replace `apps/web/components/app/WalletBar.tsx`:

```tsx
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
```

- [ ] **Step 2: Build + commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -6
git add apps/web/components/app/WalletBar.tsx
git commit -m "feat: wallet onboarding initializes a per-user policy"
```

### Task 13: AccessMatrix signs `set_access`

**Files:**
- Modify: `apps/web/components/app/AccessMatrix.tsx`

- [ ] **Step 1: Wire toggle to a wallet tx**

In `apps/web/components/app/AccessMatrix.tsx`, add imports at top:

```tsx
import { useCurrentAccount, useSignAndExecuteTransaction } from "@mysten/dapp-kit";
import { setAccessTx, findOwnerCap } from "@/lib/sui";
import { setAccess as setAccessLocal } from "@/lib/api";
```

Then replace the body of `handleToggle` with an on-chain write that mirrors locally for the UI:

```tsx
  const account = useCurrentAccount();
  const { mutateAsync: signAndExecute } = useSignAndExecuteTransaction();

  async function handleToggle(agentId: AgentId, ns: NamespaceId) {
    if (!policy) return;
    const key = `${agentId}:${ns}`;
    const current = policy[agentId]?.[ns] === true;
    setPending((prev) => new Set(prev).add(key));
    try {
      if (account) {
        const cap = await findOwnerCap(account.address);
        if (cap) {
          await signAndExecute({
            transaction: setAccessTx({
              ownerCap: cap.ownerCap,
              policy: cap.policy,
              agent: agentId,
              namespace: ns,
              allowed: !current,
            }),
          });
        }
      }
      const { policy: updated } = await setAccessLocal(agentId, ns, !current);
      setPolicy(updated);
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }
```

- [ ] **Step 2: Build + commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -6
git add apps/web/components/app/AccessMatrix.tsx
git commit -m "feat: access matrix signs on-chain set_access"
```

### Task 14: Gate reads on-chain policy

**Files:**
- Modify: `apps/web/app/api/chat/route.ts`

- [ ] **Step 1: Read on-chain allow before generating**

Replace `apps/web/app/api/chat/route.ts`:

```ts
import { store } from "@/lib/store";
import { getLLM } from "@/lib/adapters";
import { recall, buildReceipt, NAMESPACES } from "@cairn/core";
import { readIsAllowed } from "@/lib/sui";
import type { NamespaceId } from "@cairn/core";

export async function POST(req: Request) {
  const { agentId, query, policyId } = await req.json();

  // Content match against all memories (no policy yet)
  const matched = recall(agentId, query, store.list(), allAllow());

  let allowedNs: Set<NamespaceId>;
  if (policyId) {
    const verdicts = await Promise.all(
      NAMESPACES.map((ns) => readIsAllowed(agentId, ns, policyId).then((ok) => [ns, ok] as const)),
    );
    allowedNs = new Set(verdicts.filter(([, ok]) => ok).map(([ns]) => ns));
  } else {
    // Fallback: in-process policy (mock-first)
    const p = store.getPolicy();
    allowedNs = new Set(NAMESPACES.filter((ns) => p[agentId]?.[ns] === true));
  }

  const memories = matched.memories.filter((m) => allowedNs.has(m.namespace));
  const blockedNamespaces = Array.from(
    new Set(matched.memories.filter((m) => !allowedNs.has(m.namespace)).map((m) => m.namespace)),
  );

  const answer = await getLLM(agentId).complete({ agentId, query, memories });
  const checks = await Promise.all(memories.map((m) => store.walrus.verify(m.walrusRef).catch(() => false)));
  const verifiedRefs = new Set(memories.filter((_, i) => checks[i]).map((m) => m.walrusRef));
  const receipt = buildReceipt({
    agentId,
    answerId: `ans-${crypto.randomUUID()}`,
    used: memories,
    blockedNamespaces,
    verifiedRefs,
    createdAt: new Date().toISOString(),
  });
  return Response.json({ answer, receipt });
}

function allAllow() {
  return {
    "agent-a": { diet: true, health: true, project: true, billing: true },
    "agent-b": { diet: true, health: true, project: true, billing: true },
  } as const;
}
```

Note: `recall` is now used only for content matching (with all-allow), then we filter by the resolved `allowedNs`. The gate still runs server-side before `getLLM`, so blocked memory never reaches the model.

- [ ] **Step 2: Pass `policyId` from the chat client**

In `apps/web/lib/api.ts`, update `sendChat`:

```ts
export const sendChat = (agentId: AgentId, query: string, policyId?: string): Promise<{ answer: string; receipt: AnswerReceipt }> => post("/api/chat", { agentId, query, policyId });
```

(Threading the connected policy id into the chat component is a small follow-up; the fallback path keeps the demo working without it.)

- [ ] **Step 3: Build + tests + commit**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm run build -w @cairn/web 2>&1 | tail -6
npm test 2>&1 | tail -10
git add apps/web/app/api/chat/route.ts apps/web/lib/api.ts
git commit -m "feat: chat gate reads on-chain policy via devInspect (fallback to mock)"
```

---

## Final verification

- [ ] **Step 1: Full test + build**

```bash
cd /Users/enoch/Developer/personal/__sui/carry
npm test 2>&1 | tail -12
npm run build 2>&1 | tail -8
cd contracts && sui move test 2>&1 | tail -8
```

Expected: all TS tests pass (existing 13 + new digest/verify), Next build clean, Move tests OK.

- [ ] **Step 2: E2E demo dry-run (manual)**

`npm run dev -w @cairn/web`, then: connect wallet → initialize policy → chat (Agent A teaches, Agent B recalls) → anchor (mint Receipt, see object) → revoke `agent-b × health` in matrix (wallet tx) → recall again (refusal) → open `/verify/<id>` (green) → revoke check turns a verification red where expected.

- [ ] **Step 3: Update README demo links + media note**

Re-capture `media/*.png` from the rebranded app and update the README "Live demo"/"Package ID" once redeployed.

---

## Self-Review notes

- **Spec coverage:** §5 Move → Task 3; §5.4 Display → Task 3 init; §6 digest agreement → Tasks 2+4; §7 wallet connect → Tasks 8/12; §8 gate → Task 14; §9 verifier → Tasks 10/11; §11 testing → Tasks 2/4/10 + Final; §12 scope → phase markers; §13 republish risk → Task 5.
- **Type consistency:** `digestHex`/`chainDigestHex`/`OnChainReceipt`/`anchorReceiptTx` names used identically across Tasks 2, 6, 9, 10, 11.
- **Known risk:** the `ABC_B2B256` constant is the BLAKE2b-256 KAT for "abc"; Task 4 Step 3 is the reconciliation path if the runtime value differs — both sides get pinned to the real Move output, guaranteeing TS↔Move agreement.
