# Phase 7L — private mainnet submission preparation

Owner closed 7K and approved development/testing of 7L on 20 December
2026. Draft PR #2, development branch only. No VPS changes, writer
credential issuance, Core restart, submission, public route or merge
authorized by this phase.

## Implementation and scope

- Reuse the durable regtest coordinator, not a second divergent signing
  or submission system. Regtest entry point still rejects mainnet.
- Private mainnet composition uses the independent reader and separate
  submitter role with fixed loopback 8332, whitelisted methods and
  root-issued systemd credentials. No caller-supplied credential path,
  port, relay, generic RPC interface, or public listener.
- Mainnet requires a root-issued, exact-transaction approval (purpose
  bc1q21-mainnet-one-shot-v1; txid; SHA-256 of canonical lowercase ASCII
  signed hex; exact fee in sats; expiry epoch milliseconds, at most
  15 minutes ahead when loaded). The approval JSON contains no raw
  transaction or secret. It is not a general permission to spend.
  A mismatched/expired approval, revoked gate, stale/unvalidated/wrong
  chain, changed tip, missing/expired preflight, excessive fee, fee
  mismatch, mempool rejection, missing safety state or uncertain RPC
  outcome fails closed. No signing or keys on the server.
- Existing fee guard: 0.01 BTC/kvB ceiling, exact fee from
  testmempoolaccept, zero maxburnamount on sendrawtransaction.
  See the installed Core version's [testmempoolaccept](https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/testmempoolaccept/)
  and [sendrawtransaction](https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/sendrawtransaction/)
  references. Acceptance is not confirmation.
- One-shot pilot is intentionally stricter than normal public
  operation: an empty durable marker remains after **any attempted
  submission**, including an exact acknowledgement. New writes remain
  disabled across restart. Explicit owner reconciliation and new
  authorization are necessary for each pilot funding/release attempt.
  No auto-retry or public reset. Read and receipt paths remain accessible
  when only writes stop. A stopped reader also disables writes.
- No public mainnet wiring exists. The mainnet-shaped browser rehearsal
  uses synthetic RPC only; production public write admission is still
  a later, separately reviewed change. No new node, index or capacity
  purchase proposed. Discovery's known-output-only limitation persists.

## Private deployment procedure — review only

The previous immutable 7H staging release, dedicated Node 24 binary,
service account and 7I existing reader remain intact. Do not replace
or change those pinned files. Use a separate root-owned, immutable
private release directory, exact revision and manifest to be produced
and validated before installation. The intended private unit is
bc1q21-fundraiser-private.service, same dedicated account and budgets
as the 7J probe (256 MiB memory cap, 25% CPU quota, 32 tasks).
It will need an owner-reviewed executable entry point and loopback
only integration; no public route, no automatic start/enable.

1. Prepare the final private service launcher, artifact manifest and
   owner-only stop/write-stop controls. Verify no new host path or
   port collision, live baseline, actual runtime/version, file hashes,
   existing Core/Retail/Professional health and cgroup limits. Reuse
   the read-only inventory and compare effective unit sandboxing.
2. Separate explicit owner approval before any actual VPS changes.
   Back up the **current** Core configuration (post-7I), check root-only
   backup and exact configuration/settings paths, current process,
   legacy authentication, current reader whitelist and default policy.
   Do not revert to a pre-7I backup or change existing permissions.
   Add only a new restricted user bc1q21fundraiser-submit, securely
   generated rpcauth, and whitelist getblockchaininfo,getchainstates,
   decoderawtransaction,testmempoolaccept,sendrawtransaction. Keep all
   existing users/roles/defaults unchanged. Put the new credential
   source in the dedicated root-only config directory. No secrets in
   shell output, logs, Git or chat. Separate owner authorization for a
   controlled Core restart and rollback on any failed health/role
   verification. No writer activation by installation alone.
3. Verify actual reader/submitter authorization and harmless forbidden
   RPC denials without submitting anything. Core remains loopback-only.
   Validate original retail Core API and both sites after restart.
   Service uses LoadCredential for core-reader, core-submitter and
   pilot-approval, exact root-owned read-only credential mount and
   effective ACL. Dedicated StateDirectory bc1q21-fundraiser-private
   mode 0700, persistent empty safety marker only. Stop and write-stop
   switches are owner-controlled, checked before work and RPC sends;
   missing/unsafe switches fail closed. No automatic marker removal.
4. Private end-to-end acceptance via owner access only, with no
   public nginx route or exposure. Prepare a small owner-selected
   mainnet pilot only after independent review and browser testing.
   Owner independently reviews signed transaction outputs, total,
   fee, release time and recipient; approve that exact transaction,
   with bounded expiry, before issuing one-shot credential. Signed
   bytes originate in the browser; no seeds enter the VPS or chat.
   An accepted txid is verified independently on-chain. Stop service,
   remove approval, reconcile safety bit before any fresh authorization.
   Use the same procedure for subsequent deposits and release where
   applicable. No indefinite pilot write permission.
5. Rollback: stop private service, revoke approval and disable writes;
   remove only its own transient unit/control files after process
   exit. Preserve any safety bit and immutable backups until the owner
   reconciles. If new Core role installation breaks an existing service,
   restore exact current backup, controlled restart and verify existing
   reader, legacy RPC, Core synchronization and both production sites.
   No nginx edits during private pilot. No public deployment without
   separate review of public admission/abuse and explicit owner approval.

## Verification

Synthetic unit tests exercise exact approval, expiry/clock rollback,
one-shot state surviving restart, wrong transaction/network, changed
tip, stops, missing credentials and ambiguous send. Ubuntu disposable
systemd checks authenticate the fixed reader and submitter files and
exact approval using genuine LoadCredential ACLs, simulated RPC on a
private network with **no live blockchain access**. Existing full
real Bitcoin Core regtest browser lifecycle and independent recovery
remain the integration regression. No live mainnet submission claimed.

## Closure — 20 December 2026

Owner accepted Phase 7L and authorized Phase 7M preparation only.
Development revision 31906893587adf9d44c41626349ead6aa893c4a6 passed
133 JavaScript and 61 Python local checks. Push CI 50671486075 passed
33 steps; draft PR CI 50671616471 passed 30 steps, with three read-only
live public fixture probes intentionally push-only. Both passed the
real systemd private writer ACL test with synthetic RPC, and the real
isolated mounted regtest lifecycle. 94,000 regtest sats contributed,
92,100 received, 1,900 mining fees, no repeat setup fee, common omission
recovered. No live writer or real transaction authorized or installed.
