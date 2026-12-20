# Phase 7I — prepare limited Core access

20 December 2026: owner approved preparation, not the actual configuration
change, Core restart, app activation, mainnet spend, merge or deployment.
7H is closed. Use existing VPS and existing pruned Bitcoin Core 30.0.0.

## Single read-only reconciliation

Run tools/core-reader-preparation.py as owner via sudo, using reviewed
immutable commit and SHA256. Check actual flat Core config compatibility,
settings.json and daemon arguments, safe config files, active Core systemd
unit and timeouts, loopback-only RPC, validated synchronized mainnet,
existing product GETs and an actual Core-dependent Retail API GET.
The latter route returns the result of a legacy backend-authenticated
Core RPC (Retail commit e0dc9a47bb8aa08f079d913edc699078c11ab22e,
Backend/main.py, lines 106–126). No config, passwords, cookie contents,
raw arguments, wallet data or logs are printed. No scan or service change.
Four focused synthetic tests exercise accepted/rejected config, settings
and CLI shapes. The diagnostic is deliberately conservative; any false
or incomplete observation requires reconciliation, not a blind edit.
A green result authorizes review of an install procedure, not execution.

## Proposed reader-only change (separate approval)

The existing Core primary config had one legacy user/password and no
rpcauth, whitelist, include or scoped auth at 7E. Confirm that this is
still true, including runtime settings and service arguments. Keep all
existing credentials, config bytes, RPC bind and access unchanged.
With owner approval only, append three lines (placeholders, not credentials):

    rpcwhitelistdefault=0
    rpcauth=bc1q21fundraiser:<random-salt>$<HMAC-SHA256>
    rpcwhitelist=bc1q21fundraiser:getblockchaininfo,getchainstates,validateaddress,getblockhash,getrawtransaction,decoderawtransaction,gettxout

Core 30 defaults to denying all RPCs for unlisted users when any whitelist
exists unless explicitly configured otherwise. Default=0 preserves existing
unlisted access; the listed Fundraiser reader remains restricted to the
seven named methods. No writer, wallet, scan, or stop privileges for reader.
Sources specific to the deployed version:
- https://github.com/bitcoin/bitcoin/blob/v30.0/src/httprpc.cpp
- https://github.com/bitcoin/bitcoin/blob/v30.0/share/rpcauth/rpcauth.py

Generate a fresh 32-byte random password as 64 lowercase hex characters
and independent 16-byte salt on the VPS only. HMAC uses ASCII salt as key
and ASCII password as message. The dedicated root-only credential source
(/etc/bc1q21-fundraiser/core-reader, 0600) contains user:password plus LF.
Future systemd LoadCredential delivers it to the private service; no
credential in repo, logs, command arguments, shell history or browser.
No plaintext new password in bitcoin.conf. The root-only original
configuration backup must contain original exact bytes and metadata.

## Maintenance and rollback gate

After reconciliation, prepare the exact commands for the actual identified
unit and ask owner for a separate controlled maintenance window. Existing
Core-dependent products may briefly lose access during the Core restart;
avoid transactions during the window. No Retail, Professional or nginx
restart. Recheck current config/identity immediately, refuse concurrent
changes, create secure backup and credential exclusively, preserve Core
config owner/mode, replace atomically in the same directory, and fsync.
Do not restart until owner explicitly approves the configuration and restart.
Verify Core returns synced mainnet, legacy RPC and actual Retail backend
work, both product URLs respond, and reader authentication permits
getblockchaininfo but rejects harmless getnetworkinfo with HTTP 403.
Never probe destructive or expensive RPCs. No mainnet transaction.
If reload/restart or verification fails, stop and follow the separately
approved recovery plan: restore exact original config and metadata,
remove the unused new credential, controlled restart of the same Core
unit, verify existing callers. No repeated speculative restart attempts.
The actual unit, effective configuration and shutdown timeout must be
established before finalizing the command and time budget. A green
preflight is not a guarantee of zero downtime or successful restart.

Next: activate only the reviewed one-shot private stage service after
separate approval, observe existing product health and capacity; continue
private production-shaped integration, independent security review and
physical end-to-end pilot before final owner-approved launch.

## Owner read-only reconciliation — directory mode

Initial pinned diagnostic stopped at the directory permission gate (line
169). Owner reported root/home root-owned 0755, /home/bitcoin bitcoin-owned
0750, /home/bitcoin/.bitcoin bitcoin:bitcoin 0775, bitcoin.conf
bitcoin:bitcoin 0600, and absent settings.json. This was a conservative
preparation stop, not a runtime or product failure. Do not chmod directories
or change existing product access. The revised read-only diagnostic records
the actual data directory mode and accepts a group-write exception only
for the bitcoin-owned data directory with bitcoin's primary group, no
enumerated non-root/non-bitcoin members (including primary and supplemental
groups), no POSIX ACL, no other write, and safe ancestors. This is an
inventory of visible account membership, not a proof against stale process
groups, unusual NSS configuration or concurrent changes. A future
installation procedure must recheck and reconcile effective access before
writing. If the group is shared or uncertainty remains, stop for owner review.
The independent read-only observations now report sanitized failing function
names/lines rather than abandoning the whole report at the first discrepancy.
The new guard test uses synthetic accounts, modes and ACLs; no VPS changes.

Previous commit PR CI 50635462036 passed. Push CI 50635456304 passed its
preparation guard tests but failed the standalone offline recovery interface
PASS-marker assertion (exit 1), like the earlier intermittent failure. Cause
remains unproven; no waiver. New commit will run the existing workflow;
resolve/reconcile the browser assertion before launch, not by changing the
live VPS. Revised local targeted tests: 5 passed.
