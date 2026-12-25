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

## Owner reconciliation evidence and controlled maintenance procedure

Owner's revised diagnostic: data-path compatible (bitcoin primary group
exclusive to enumerated bitcoin/root identities, no POSIX ACL), mainnet
synced, loopback-only 8332, bitcoind.service running (stop timeout 10min,
start timeout 1min 30s), no settings override, Retail and Professional HTTP
and authenticated Retail Core API all pass, no stage unit or config path.
Only the exact literal comparison of rpcallowip was false. Owner's targeted
read-only query confirmed `rpcallowip=127.0.0.1`. This is the same address
as 127.0.0.1/32; Bitcoin Core 30 explicitly supports single-address as well
as CIDR syntax (https://github.com/bitcoin/bitcoin/blob/v30.0/src/httpserver.cpp,
InitHTTPAllowList). Accept either exact single-loopback form; reject broad
or duplicate allow entries. Preserve the original bytes, including that
setting. The previous check returned early on the literal mismatch, so the
corrected comprehensive guard is to run immediately before any authorized
write, not require another manual read-only round trip now.

The actual install/restart helper is tools/install-core-reader.py. Owner
approval for configuration change AND maintenance window, including one
rollback restart if safely needed, is separate from previous preparation
approval. No script may execute before that gate. It reuses the pinned
corrected prep guard, verifies the exact observed active unit/timeouts,
exclusive account membership, absence of an unrelated active process
using the bitcoin group, no pending systemd job, protected config
mode/owner/group/link count and no unexpected xattrs. All existing
configuration bytes must be valid and compatible; never reconcile
unexpected settings automatically.

1. Create new /etc/bc1q21-fundraiser root:root 0700 exclusively; create
   root-only 0600 exact original config backup, random reader credential and
   state metadata (owner/group/mode, digests of original/candidate/credential).
   No public output of those digests or contents. fsync files and directory.
2. Append only the three reader configuration lines as specified above.
   Atomic same-directory replacement, retaining original bitcoin owner,
   group and 0600 permissions, compare original bytes and inode/metadata
   immediately before replacement; no chmod of existing directories.
3. Restart only bitcoind.service once; no nginx or product restart. Allow
   up to 720 seconds for the observed service stop/start and approximately
   five additional minutes of bounded health polling (individual RPC/HTTP
   probes may extend this slightly). This is a safety ceiling, not an outage
   prediction. Do not interrupt owner command; abstain from creating or
   releasing gifts during the maintenance interval.
4. Verify synchronized validated pruned mainnet and legacy RPC, one
   loopback listener and same active unit, existing Retail Core API and
   both product pages; dedicated reader allowed getblockchaininfo and
   getchainstates, denied harmless getnetworkinfo with HTTP 403. No wallet
   RPC, submission, scan, writer credential, service unit load or public
   activation. Verify resulting config and credential bytes.
5. If step 2–4 fails after secure backup preparation, the explicitly approved
   rollback restores exact original configuration bytes and original
   owner/group/mode only if there is no pending Core job, no concurrent
   config edit, no later stage, and account/file guards still hold. If a
   restart was attempted, restart the same unit once and verify legacy
   health; remove the unused credential only after restoration succeeds.
   Backup/state retained root-only for owner review. If rollback cannot
   proceed, stop and keep backup; do not issue further speculative restarts.
   If interrupted/review required, separately approve the exact recovery
   command `--owner-approved-reader-rollback` after reconciling state.
   An interruption or host failure cannot be made transactionally atomic;
   original file timestamps are not promised (bytes/owner/group/mode are).

No implementation or installation of Fundraiser unit, route, writer,
wallet or public application in this phase. Future systemd LoadCredential
source requires root-only credential created here. Private stage activation
remains separately gated. The 5 corrected preparation and 7 installer
synthetic tests pass locally (exact HMAC, no plaintext password in config,
atomic replacement/restore, concurrent edit refusal, private file guards,
HTTP deny test, pending-job guard, mocked single rollback on failure and
pinned helper). No actual restart in tests. Existing CI runs automatically;
at preceding ca46f01 commit PR run 50636241224 passed, push run
50636236389 again failed standalone offline recovery interface assertion.
This recurring CI inconsistency must be resolved before launch, not waived.

## Owner-approved installation attempt: conservative datadir stop

Owner approved Core configuration/restart including safe rollback. Both
exact-commit CI runs at 850df4863be221089882a41569861169c63b4bde passed
(push 50637010499, PR 50637017660), including the preceding intermittent
offline UI assertion. Owner ran the SHA256-verified install command;
`READER INSTALLATION STOPPED: pre-install-baseline` occurred before any
backup/credential creation, file replacement or restart. Corrected read-only
diagnostic showed every observation except primary config compatibility
passed, including all three bind/allowip/port literal checks, legacy pair,
stage absence, service identity/timeouts and Retail/Professional health.
Owner printed only flat config key names: daemon, server, txindex, prune,
blockfilterindex, listen, maxconnections, rpcbind, rpcallowip, rpcport,
rpcuser, rpcpassword, dbcache, mempool, datadir. The additional datadir
key was conservatively rejected by our allowlist. No value was disclosed.
Accept it only if omitted or exactly the previously established
/home/bitcoin/.bitcoin (optionally a trailing slash); reject a different
path, multiple entries, or negation. Confirm actual value automatically
inside the existing pre-install guard. Preserve every existing config byte.
The corrected guard also reports sanitized datadir match, reserved legacy
role collision, unexpected relevant option *names* and complete baseline
on a stop; never raw values. No new scope or live changes. Retry only the
revised pinned helper after automated checks, under the existing explicit
owner approval of the same config/restart and safe rollback. 6 preparation
and 8 installer tests pass locally; baseline rejection output test proves
no writes/restart. No actual config change, restart or app activation yet.

## Correct server layout — owner-confirmed

The second approved attempt also stopped before any backup, credential,
configuration write or restart. Sanitized baseline showed all checks
except datadir matching passed. Owner read-only evidence establishes:
- Running bitcoind.service explicit `-conf=/home/bitcoin/.bitcoin/bitcoin.conf`;
  no -datadir argument. Primary config contains `datadir=/var/lib/bitcoind`.
- /home/bitcoin/.bitcoin is its own resolved directory, mode 0775;
  bitcoin.conf mode 0600, no settings.json.
- /var/lib/bitcoind is its own resolved directory, mode 0700;
  no bitcoin.conf, existing settings.json mode 0600.
- Active daemon file descriptors include /var/lib/bitcoind/.lock,
  blocks/.lock, debug.log and chainstate/LOCK.

Previous references to the configuration directory as the blockchain
data directory, and to absence of an active settings file, were incorrect.
No prior directory mode or configuration was changed. Core v30 resolves
the settings file against the network-specific data directory (see
https://github.com/bitcoin/bitcoin/blob/v30.0/src/common/args.cpp,
GetSettingsPath). The revised prep separately validates CONFIG_DIR
/home/bitcoin/.bitcoin (existing narrow group-write exception) and DATA
/var/lib/bitcoind (bitcoin-owned 0700, no POSIX ACL); requires the exact
datadir setting, explicit correct daemon -conf argument, observed active
data and chainstate locks, and readable private settings.json in the true
data directory with no relevant overrides. Reject alternative config or
settings locations. Legacy CLI explicitly selects the correct config and
data directory; v30 CLI uses the existing named credentials where
rpcpassword is set (https://github.com/bitcoin/bitcoin/blob/v30.0/src/bitcoin-cli.cpp).
Installer and rollback recheck both paths and actual settings; post-restart
check confirms the same running service/data locks and settings. No data
migration, directory permission change, new node or settings modification.
Same approved scope: append only the three reader lines to the original
home-directory configuration, backup, controlled restart/rollback.
Nine local preparation and eight installation tests pass, including
distinct directory identities, actual settings path and alternate-file
refusal, explicit service arguments and active data lock checks. Existing
full automated suite runs; previous 76203db commit push and PR CI passed
(PR after one unchanged rerun of the intermittent offline UI assertion).
No actual Core configuration or restart yet. No extra manual read-only
round trip required; corrected installer reports complete baseline and
stops before any write on an unexpected discrepancy.

## Successful live installation and formal closure — 20 December 2026

Exact owner-approved helper commit
8108856ef64a853ed155f6e2724df7c8860a6243 had successful CI push
50638916776 and PR 50638923118, including the offline UI test on the
initial attempts. Owner reported both pinned SHA256 checks OK and:
- READER_CONFIG_INSTALLED_ROOT_ONLY_BACKUP_READY
- CONTROLLED_CORE_RESTART_STARTED
- CORE_SYNC_LEGACY_RPC_RETAIL_PROFESSIONAL_PASS
- READER_AUTHORIZED_READ_AND_FORBIDDEN_METHOD_403_PASS
- NO_FUNDRAISER_UNIT_OR_PUBLIC_ACTIVATION

No rollback was triggered. Exact previous configuration retained as a
root-only backup, separate root-only reader credential and state; only
approved reader lines added, existing configuration and data paths/modes
preserved. Postchecks confirmed validated synchronized mainnet, existing
legacy RPC (including Retail's Core-dependent API), Retail and Professional
HTTP, authorized reads and denial of the harmless unlisted method.
This is owner-reported execution evidence, not an independent audit.
Owner explicitly accepted formal closure of Phase 7I and approved Phase
7J preparation. No public deployment, writer, transaction, unit
installation or service activation authorized by that preparation approval.
