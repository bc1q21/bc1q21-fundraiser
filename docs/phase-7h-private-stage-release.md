# Phase 7H — fixed private staging source files

Owner formally closed Phase 7G and approved preparation of 7H on
19 December 2026. This is the shortest next integration step, not
rebuilding the product. We will use the installed, verified private
Node v24.24.0 runtime, existing VPS and existing pruned Core. No new
server, node, npm dependencies or public application release.

## Scope

The 7F one-shot read-only staging runner is a *small subset* of
Fundraiser, not the complete fundraising application. Install only
its previously reviewed 10 static JS source files and 1 inert
.service.review file. Their commit is pinned
327f1c7ba4589246c4a4de9d26f61c15fd24a96a; exact SHA256 manifest in
tools/install-stage-release.py and the 7G.2 review. All 11 blobs
match immutable 7F review; no code changes to stage runner.
No dynamic download of dependencies or use of branch-head source.

Proposed new paths:
- /opt/bc1q21-fundraiser/stage
- /opt/bc1q21-fundraiser/stage/release
- under release, tools/, server/, infrastructure/production-candidate/
  and the exact 11 files listed in the manifest.

New directories root:bc1q21-fundraiser 0750; files same owner/group
0440, non-executable, no writable release contents. The .service.review
file stays inside release, not /etc/systemd/system. No new user,
credentials, /etc or /var/lib Fundraiser path, app process, listener,
unit installation, systemd reload, Core change/restart, mainnet spend,
merge or public deployment. No change to runtime or account. Runtime
and release are independent from Retail and Professional.

## Owner-execution procedure (review and approval required)

1. Download install-stage-release.py, pinned corrected
   vps-runtime-preflight.py and install-private-runtime.py into a new
   private owner 0700 temp directory. Use exact commit URLs and
   review-pinned SHA256, no curl-to-shell. The stage installer
   independently verifies the runtime helper SHA256, which in turn
   verifies the preflight bytes. Do not invoke the runtime installer
   again.
2. As Dale, invoke stage helper with --prepare-source-only
   --handoff "$d/stage-source". Download the fixed 11 files as flat
   unique filenames from the immutable 7F commit over HTTPS with
   fixed origin, no redirects, bounded size/timeout, stripped
   environment; verify every digest. No application code executed.
3. Only following separate explicit owner file-install approval:
   sudo /usr/bin/python3 -I -B "$d/install-stage-release.py"
   --owner-approved-stage-files-only --handoff "$d/stage-source".
   Expect exact existing runtime-only namespace and restricted account,
   no stage unit nor config; require baseline memory/disk/cgroups, exact
   Core version and sync; healthy nginx/Retail/Professional, exact
   safe Core CLI and no global Node. Verify runtime digest, owner/modes
   and restricted account, plus --version as that account. Refuse on
   any unexpected existing files or failed health check.
4. Create stage/release and nested dirs exclusively root-only, copy
   each bounded regular owner-private non-symlink single-link file by
   exact digest to fresh destination, fsync and set root/group read-only
   modes. Verify every file hash/size, modes, owners, exact directory
   contents, and runtime checksum. As restricted Fundraiser account
   run Node CLI --check on each of 10 JS files with clean environment
   only: syntax check without application execution
   (https://nodejs.org/download/release/v24.20.0/docs/api/cli.html#-c---check).
   This is not a dynamic import/integration/egress or load test; the
   static import closure was reviewed in 7G.2. Repeat release/runtime
   verification, identity and existing product/Core checks. Remove
   temporary handoff on normal shell exit.

On caught failure remove only newly-created exact file paths and empty
directories in reverse order (no recursive deletion, no runtime or
account removal). If unexpected contents or interruption leave state,
stop and reconcile, no blind retry. If owner later requests rollback
after success, separately review exact stage contents and no consumers,
unit/credentials/config, stop if later stage is present; remove only
manifest files and empty stage dirs, verify unchanged runtime/account
and product health. Root administrator concurrency/host outage can
interrupt cleanup; no claim of atomic whole-tree rollback.

## Evidence and path to launch

Six focused synthetic tests cover immutable manifest and helper hashes,
expected baseline gates, private exact handoff, bounded copy and
ownership/mode/symlink/hardlink/nonreplacement rejection, exact release
tree/digests/modes, mocked syntax-only success/failure/rollback and
privilege guard. No actual root permissions or VPS operation in CI.
All 10 immutable JS sources parsed locally; local 124 JS and 29 Python
tests pass. Reuse existing full automated regression workflow; no
additional manual repetitions of previously successful lifecycle tests.
New GitHub checks and actual owner VPS source installation pending.

Then proceed without needless scope expansion: prepare and separately
approve limited Core reader configuration and controlled maintenance
window, verify old callers/new read-only restriction; separately
approve unit loading and one bounded observation; measure resource and
product health. Continue production-shaped private integration with
reader/submitter separation and only approved changes, independent
security review, physical end-to-end mainnet pilot for repeated
deposits/release and explicit final deployment approval. No timeline or
capacity guarantees. The unit remains a review file until a later gate.

## Formal closure — 20 December 2026

Owner execution of the approved SHA256-pinned installer succeeded:
`STAGE_SOURCE_VERIFIED 327f1c7ba4589246c4a4de9d26f61c15fd24a96a 11`,
`STAGE_PRE_INSTALL_BASELINE_PASS`,
`STAGE_SOURCE_INSTALLED 327f1c7ba4589246c4a4de9d26f61c15fd24a96a 11`,
`STAGE_SOURCE_HASH_MODE_AND_JS_SYNTAX_PASS 10`,
`RETAIL_PROFESSIONAL_CORE_POSTCHECK_PASS`, and
`NO_UNIT_CREDENTIAL_CONFIG_OR_APPLICATION_ACTIVATION`.
GitHub PR run 50558076980 and push run 50558071678 both passed
(the push browser smoke initially failed and passed on unchanged rerun).
Owner approved formal closure and Phase 7I preparation. No active
Fundraiser service, credential, Core configuration change or public release.
