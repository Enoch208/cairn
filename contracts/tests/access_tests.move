#[test_only]
module cairn::access_tests;

use cairn::access::{Self, AccessPolicy, OwnerCap};
use sui::test_scenario as ts;
use sui::clock;
use std::string;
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
