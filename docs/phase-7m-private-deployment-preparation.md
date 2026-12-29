# Phase 7M — private deployable service and submitter installation preparation

Owner approved 7L closure and preparation of 7M, 20 December 2026.
Development branch and draft PR only. **No installation, restart,
activation, approval issuance, mainnet broadcast, merge or public
deployment authorized or performed in this phase.**

## Private service

The two reviewed unit variants are for the *same* fixed systemd identity
bc1q21-fundraiser-private.service. They use the installed, pinned Node
runtime, service account, 256 MiB memory/25% CPU/32 tasks and a distinct
immutable private release. They have no Install section and do not
enable/start automatically. First reader-only, later exact-transaction
pilot. Reader unit loads only core-reader, and cannot preflight or
broadcast. Pilot loads separate core-submitter and pilot-approval,
using validated systemd credential ACLs and the same one-shot 7L
coordinator. The root-only source credential directory is inaccessible
within either service namespace. Both use an owner-only Unix-domain HTTP
socket rather than opening a loopback TCP port or exposing nginx.
The 0700 runtime directory and owner-only socket allow root and the
locked service account, not other local accounts. No public browser
access, arbitrary RPC, static file hosting, cookies, service request
logging, server signing or database. Exact bounded JSON requests, one
active request, no queue, malformed/oversized requests rejected. Only
the fixed read operations (tip, funding-window, release-window, receipt)
and in pilot mode preflight/broadcast can reach the coordinator.

Owner controls reside in a separate root-owned /run/bc1q21-fundraiser-private-control
directory mode 0755. Positive zero-byte root:root 0444 permit-read and
permit-write files are required; missing/unsafe control means stop.
Read revocation also stops writes. Observed revocations latch for the
life of the process; do not restore a permit to resume an existing
process, instead stop, reconcile and start a newly authorized one.
On SIGTERM stop accepting and disable in-flight future work; already
dispatched RPC can have succeeded, so retain and reconcile marker.
Pilot-only StateDirectory is 0700 and contains only the persistent
empty submission-pending marker. Never automatically delete marker;
after any attempt, even a successful acknowledgement, stop, independently
verify and reconcile before new manual authorization. Unix socket is
automatically removed by systemd; no manual recursive cleanup. Runtime
limited to 900 seconds, no auto restart.

## Exact private source release

tools/install-private-pilot-release.py contains SHA-256 for all 19 files
including the exact transitive JS dependency closure and both reviewed
units. Unprivileged download from an explicit full Git commit into 0700
private handoff; copy only exact fixed bytes from nonsymlink 0600 files
into fresh root-owned release, 0750 directories and 0440 files (service
group read only). Reuse pinned 7H/runtime/inventory helper scripts,
verify original immutable 7H files and runtime, require no unit or
private state collision, parse JS under restricted identity (no
execution/import/start). Guard updated specifically for the existing
7I root-only reader credential directory, not arbitrary collision paths.
Check existing Retail/Professional/Core before/after. Rollback removes
only files/directories created by the failed attempt. No unit install,
credential/config change, service start, or Core restart in this step.
Do not use older 7H/7J installer against the new tree: their exact
older namespace checks deliberately fail once new files exist.

## Restricted submitter installer

tools/install-core-submitter.py reuses hash-pinned 7I support primitives
and requires the exact **post-7I** Core config, rebuilt from the original
root-only backup, verified reader credential and install state. Config
paths, current Core process, synchronized mainnet and both products
checked; private units/control or safety state must be absent. Any
configuration drift calls for owner review instead of blind overwrite.
Separate read-only preflight or separately approved install/restart
action. Append only new rpcauth and rpcwhitelist lines for
bc1q21fundraiser-submit (five methods: getblockchaininfo,getchainstates,
decoderawtransaction,testmempoolaccept,sendrawtransaction). Preserve
rpcwhitelistdefault=0, legacy RPC, reader role, all unrelated bytes
and original backup. New random secret root-only; no secret/config/raw
log output. New distinct backup and state hash the exact current config.
One controlled Core restart; verify read authorization and forbidden
method 403 for both roles, existing Core/Retail/Professional health.
No sendrawtransaction test or real transaction; actual send requires
later private pilot. Rollback if safe restores only post-reader bytes,
checks Core job and exact current candidate/backup, restarts if
necessary, checks reader/legacy/sites and deletes only verified
submitter credential. Retain backups. Never restore pre-reader backup
or clear a submission marker. After private activation, rollback tool
requires owner reconciliation of all unit/control/state before use.
Do not automatically retry. No production host changes in 7M.

## Next controlled deployment step

After successful automated checks and owner review, request separate
approval to install immutable files and run read-only submitter
preflight. These can be one owner-run command, with pinned Git revision
and checksums, no restart or activation. Then request explicit approval
for the *actual* restricted role installation plus one Core restart
and rollback if needed. Only after that prepare the bounded private
reader activation and physical owner browser acceptance; for the
pilot use the separate approval per exact browser-signed transaction,
not a general-purpose mainnet write permission. The private socket
does not itself provide the browser page; an owner-only browser bridge
or local signing/transport handoff is a separate reviewed integration,
never public nginx. Independent security review and actual small-value
pilot still required before public deployment. No additional VPS or
new node indicated. Reuse existing tests, do not re-run broad VPS stress
or blockchain scans.

## Automated evidence scope

Local unit tests of owner permits/admission, one active request, strict
read/write schemas, source closure/manifest, exact role config addition,
prior reader verification, forbidden method tests, failure and rollback.
The local workspace denies Unix listen; test HTTP behavior over
disposable loopback there only. CI additionally loads the actual
reviewed unit variants on disposable Ubuntu (fixed unit identity, real
LoadCredential ACL, runtime/state directory permissions, Unix socket,
root/non-service UID access check, permission removal, durable marker)
using synthetic RPC and PrivateNetwork=yes. Does not touch live VPS,
real funds or testnet/mainnet for submission. Existing regtest and
browser workflow retained.
