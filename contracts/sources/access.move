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
        chain_head: vector[],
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
