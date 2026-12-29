# Phase 7T — live pilot safety preparation

## Scope and authority

Dale approved closure of 7S and 7T development on 20 December 2026
(draft PR #2, comment 7898253380). The 7S head
26afdb63f1ee1ca68a46322e8f40ac79ba716221 passed both full CI runs
(50704162614 and 50704171464). No live VPS changes, unit activation,
credential issuance, real address observation, transaction, merge, or
deployment are authorized by this development phase.

## Specific safety change

The root-only, one-shot approval now requires the exact transaction ID,
SHA-256 of the signed hexadecimal bytes, fee in satoshis, reviewed mainnet
tip hash, height, median time past, review time and expiry. V1 approvals
are refused. Expiry is at most five minutes after the recorded review;
clock rollback, observed expiry or observed anchor mismatch revokes the
approval in this process. The actual private writer must validate the same
anchor during independent preflight, during broadcast, and once more
after the durable submission-pending marker exists, immediately before
dispatch. Generic writer RPC cannot call sendrawtransaction. Permission,
deadline, ticket lifetime and exact approval are checked again before
dispatch. Failed engaged attempts stop the coordinator; no automatic retry.
After a marker exists, any failure is uncertain and requires independent
reconciliation; even acknowledged mainnet send retains the marker.

This does not make Core's separate readiness and send RPCs atomic. The
chain or mempool can still change between the final response and send;
Core's consensus and mempool acceptance remain authoritative. No funds,
wallet, live credential or actual mainnet send was used. A review summary
is neither proof of its authenticity nor an approval credential. The
operator rehearsal includes the new anchor and review timestamp in its
separate decisions; it remains synthetic and cannot issue live approvals.

## Versioned release

The first installed 19-file private release is pinned to
e01d7841ee71d9a32c148378f31cdd362cd9f444. Its original installer,
pinned hash and reader-observation helper remain unchanged. The exact four
superseded server files are preserved as historical test fixtures; the
other 15 remain unchanged. The separate private-release-v2-manifest.json
pins all 19 updated candidate files; the automated test verifies both
manifests against their exact source sets, including both review units.
The new manifest is not an installer and is not proof of VPS state.

## Remaining path to actual controlled live pilot

Proceed to controlled deployment work, not another general rehearsal:

1. Prepare a narrowly scoped versioned upgrade and rollback mechanism.
   Check precise old source hashes, ownership, modes and directory topology;
   require the private unit stopped/unloaded, no active permission, no
   approval credential and no pending submission. Stage exact new hashes
   under root ownership, validate syntax and manifest completeness, keep
   the exact old tree as a disabled rollback backup. Use a controlled
   same-filesystem release switch with failure recovery and postchecks.
   Never rearm V1 on rollback. Require specific owner approval before
   any actual VPS upgrade. Leave Core configuration/credentials, retail,
   professional, nginx and public routes untouched; verify their health.
2. Prepare the authenticated normal-account to root operator handoff for
   one enrolled, owner-controlled campaign, fixed private staging paths,
   bounded request/response validation, cleanup and documented independent
   review. Private keys/backup never leave the offline device. Only the
   independently inspected transaction and recent reviewed root-verified
   chain anchor may be eligible for a V2 approval; no public packet may
   issue credentials. Do not arm a writer merely by installing files.
3. Owner separately authorizes the supervised real read, then exact
   low-value preflight and one independently approved actual submission.
   Verify the resulting transaction independently; revoke permission,
   unload the private unit and retain any unresolved marker. No public
   launch until the controlled real lifecycle and final review succeed.

No further generic testing rounds are planned; checks should be limited to
the changed deployment and actual operator boundaries, and targeted
regressions. New release activation and transaction approval are separate.
