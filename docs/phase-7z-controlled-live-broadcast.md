# Phase 7Z — controlled one-time actual mainnet initial funding

Owner approved closure of 7Y and one actual broadcast on 2026-12-21.
Exact previously inspected amounts: one 15,000-sat input; output 0 enrolled
P2SH CLTV 10,000 sats (release date 2026-12-23 00:00 UTC), output 1 existing
immutable setup fee 1,000 sats, output 2 return to original funding wallet
3,415 sats; mining fee 585 sats. No replacement signing, additional funding,
other spend, public website route, merge, Core restart, or deployment.
Actual identifiers and signed packet stay in owner-controlled private
handoff and are not committed. Independent local receipt is not confirmation
of network propagation or a later successful CLTV release.

## Supervised operation

New root-only one-shot operator invokes exact pinned 7Y independent packet
and local node acceptance routines and immutable installed V2 candidate.
Require matching exact owner-approved txid/digest, original source and
enrollment, signature and output amounts; same fully validated mainnet tip
with current unspent source and Core policy acceptance. The earlier 7Y
readback is never used as an approval. Check exact installed V2 release,
disabled V1 backup, runtime/account, root-only credential identity and role
separation, existing services and quiet resource/latency limits; require
no private unit/state/approval. Lock exact private release directory.

Only after successful fresh 7Y-style check generate root-owned 0600 V2
approval at fixed path with exact txid, digest, fee and current reviewed tip,
height, median time and review timestamp. Expiry at most five minutes
from this review and before release date. No reuse or extension. Create
exclusive root-only read/write permits (0444 empty in root-owned 0755
control directory) and exact reviewed temporary pilot unit. Manager
daemon-reload only, verify effective identity, cgroup limits and fresh
service-owned state. Credential delivery only through existing restricted
systemd ACL mount to locked account. No CLI direct send or arbitrary RPC.
Root sends the exact body over the private Unix socket for installed V2
preflight; only on exact acceptance and still-valid permission/approval
does it issue one broadcast request. The installed V2 coordinator also
rechecks Core and anchor, consumes its short-lived preflight ticket,
creates and syncs the durable pending marker before send, and rechecks
the anchor immediately before dispatch. Core acceptance is not atomic
with the preceding readiness probes; do not retry automatically on any
failure or uncertain response. A submitted or possibly submitted request
must be reconciled before any further action.

On completion/failure, revoke write then read permission, remove exact
root approval, stop only the private service, remove exact temporary unit
and daemon-reload, verify no socket/credential/control or unit remains.
Pending marker is deliberately preserved even on acknowledged send.
Any service-created empty state is also retained for review of an
aborted attempt. For postchecks permit only precisely validated
service-owned 0700 state containing either no files or the single
service-owned 0600 zero-length submission-pending marker; all other
original no-unit/approval/permission/credential/process checks unchanged.
No marker deletion or automatic retries. Uncatchable process/host failure
may leave transient files or unit until expiry/reboot; restore no permits,
reconcile state and independently ascertain transaction outcome.

After revocation, exact read-only local Core gettxout on spent source and
all three new outputs requires exact scripts/amounts and common current
tip/confirmations. If a receipt is unavailable or changes, report
uncertainty and never resubmit automatically. A zero-confirmation receipt
demonstrates local mempool acceptance, not mining or peer propagation.
Verify current Core/Retail/Professional health and V2 again after cleanup.
Retain pending marker until separate owner-authorized reconciliation.
Release lifecycle and public launch remain separate future gates.

## Targeted verification

Focused tests cover fresh anchored approval, exact request binding,
failed preflight or revoked guard, one request with no retry on timeout,
exact unit pin, retained marker and read-only receipt mismatches.
Real systemd fixture verifies the new Python socket client against the
actual installed source candidate with simulated Core and no real send.
No private recovery, actual packet, public address scan, or real funds
used in tests. The owner-approved actual run remains pending.
Bitcoin Core reference:
https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/sendrawtransaction/

## Formal closure

The owner executed the pinned one-shot command. Final fresh anchored
preflight passed; one broadcast request dispatched and acknowledged,
pending marker retained, approval and both permissions revoked and
temporary unit unloaded. Independent local readback found the spent
source and all three exact new outputs at zero confirmations. Host peak
42.89 MiB; Core, Retail, Professional and V2 postchecks passed.
Both full CI runs 50852613094 (one successful rerun of an unchanged
browser-interface check) and 50852628407 passed.
Owner then provided a public explorer screenshot showing the matching
transaction confirmed in block 981092 after about seven minutes, with
the exact 585-sat fee. Evidence comments 7920267477 and 7920480663.
Owner approved formal closure and moving to 8A on 2026-12-21.
The pending marker remains as a deliberate interlock. The next phase
independently verifies confirmed raw funding from local Core and
prepares for the eventual CLTV release; no further spend was authorized.
