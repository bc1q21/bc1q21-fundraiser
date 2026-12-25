# Phase 7U — controlled private VPS deployment

Owner authorization recorded 20 December 2026 (draft PR #2, comment
7898476572): formally close 7T; prepare and perform one controlled V2
private-files-only upgrade, with conditional rollback. No application
activation, approval credential, permission, configuration change,
Bitcoin Core restart, live address query, real transaction, public route,
merge or public deployment.

The exact 19 candidate files were reviewed in 7T at commit
cf935253bee10b30e39aef371fac379e9d25f37d. The pinned V2 manifest changes
exactly four files from the installed V1 release; all other files and
both review units are unchanged. The new helper downloads only from
that immutable commit under the normal owner SSH account, checks every
hash, and the root step copies only those exact bytes from the handoff.
The original immutable V1 tools remain unchanged and are not compatible
with the new on-server layout; they must not be used to start V2.

## Private-files-only deployment

- Start from the exact 7M private release, the 7H stage and pinned
  runtime, the installed 7O restricted Core roles, and the known inactive
  private scope. Verify the whole original release, root ownership,
  modes, absence of ACLs/xattrs, exact path set and root-only backup
  directory, restricted account, no account processes, no unit, drop-in,
  permission, pending marker or approval. Check Core roles, Core
  synchronization, loopback RPC and Retail/Professional health before
  changing anything. The post-submitter verification uses the previously
  pinned read-only probes and never prints credentials.
- Build the complete V2 release under a root-only directory
  /opt/bc1q21-fundraiser/private/release-v1-disabled/release. Verify all
  exact files; parse checked MJS on stdin in the locked service account
  using the pinned runtime, without importing or executing the modules.
  Fsync files and directories, recheck inactive scope, and perform the
  Linux renameat2 RENAME_EXCHANGE operation. There is no non-atomic
  fallback. Both directory names must reside on the same filesystem.
- After exchange, /opt/bc1q21-fundraiser/private/release contains exact
  V2; the same root-only wrapper now retains the complete exact V1 tree.
  It is not readable by the locked service account. Run Node --check
  again as that account. Verify both complete trees, original stage and
  runtime, same account, exact Core role configuration and denials,
  legacy Core/Retail/Professional health, no activation.
- If a checked failure occurs, use actual inode identities (not a
  Boolean 'swapped' flag), guard against newly active services or
  approval/safety state, and atomically exchange back if needed. Remove
  only recorded newly staged paths and verify V1 and existing product
  health. No fallback to V1 activation, configuration rollback, restart,
  or retry. If a safety check, exchange, cleanup, or verification cannot
  establish a known state, retain the trees and stop for owner review.
  SIGINT, SIGTERM and SIGHUP trigger failure handling. SIGKILL, host crash
  or power loss cannot be caught: both releases remain isolated and the
  live service was never started; manual reconciliation is required.
  Other privileged administrators must not operate the private service
  or edit these paths concurrently. The helper locks the private
  directory for its own concurrent invocations.
- Successful output explicitly reports the 19 hashes/modes/syntax, V1
  root-only backup, Core/Retail/Professional postchecks, and no
  activation. A repeated upgrade refuses the existing backup; the
  separate read-only V2 verify action can confirm the exact final
  layout. Do not delete the backup or arm an old writer.

## Verification and next gate

The focused regression uses actual Linux directory exchange, disposable
root-owned files on CI, reader-account access/backup denial, wrong
handoff, foreign paths, unsupported exchange, post-exchange fsync
failure and rollback denial on observed new activation. Existing full
regressions run once as normal CI. The actual VPS command is an owner
operation; Phase 7U cannot close without the success readback.

After deployment: one authenticated owner-to-root handoff for a specific
owner-controlled campaign, exact V2 root approval and separate owner
authorization for one real low-value preflight and submission.
