# Phase 7J — private one-shot mainnet fixture observation preparation

Owner formally closed Phase 7I on 20 December 2026 and approved preparation
only. The existing VPS, private runtime and immutable 7F source, existing
pruned mainnet node, and restricted reader are already installed and
verified. No new node/server, packages, Core configuration/restart, nginx
reload, public listener/route, signing, wallet RPC, scan, writer or
transaction. Actual temporary unit installation/start requires separate
explicit owner approval.

## Correct control-directory isolation

The installed 7F runner checks a root-owned directory and tests for a
stop marker; inability to check means unavailable. The actual 7I
/etc/bc1q21-fundraiser directory is root:root 0700 and contains its secret
credential and original config backup. DO NOT chmod, chgrp, copy, or
otherwise expose this directory to the Fundraiser account. The immutable
stage source and review-only unit on disk remain unchanged. The rendered
RUN-TIME-ONLY unit is the SHA256-pinned 7F review unit plus one temporary
diagnostic Node preload (`--import=/run/bc1q21-fundraiser-stage-control/stage-diagnostics.mjs`)
and the following read-only bind:

    BindReadOnlyPaths=/run/bc1q21-fundraiser-stage-control:/etc/bc1q21-fundraiser

Create separate fresh root-owned 0755 /run control directory containing
only the checksum-pinned 0444 diagnostic source and an optional stop marker. Inside the unit's mount namespace it
obscures the real 0700 secret directory and permits checking the marker
without listing or accessing the original files. Host root directory
remains exactly 0700, credential/backup/state remain 0600. systemd
v255 loads credentials into its service-specific credential directory
before applying the mount namespace (tagged src/core/exec-invoke.c
exec_setup_credentials at line 4455; apply_mount_namespace line 4667).
The manager reads the original root-only credential and short-lived
approval source. The bind is service-specific, read-only, not visible
on the host. Verify actual unit syntax and fail closed. References:
https://github.com/systemd/systemd/blob/v255/src/core/exec-invoke.c
https://github.com/systemd/systemd/blob/v255/man/systemd.exec.xml

## Owner execution preparation — not yet authorized to run

tools/run-private-stage.py accepts only --owner-approved-one-shot-stage
under sudo, with exact helper hashes from previously passed installations.
Reuse the immutable private release manifest (327f1c7b, 11 files), exact
private Node v24.24.0 binary SHA256 and locked dedicated account guards.
Existing root-only Core backup/state/candidate/credential integrity
checked without printing contents or hashes; actual legacy + reader check
and current Retail/Professional health. No repetition of Core install.
Verify there is no unit, drop-in, approval, stage state or control dir
collision, no pending daemon reload for the three existing services.
Do not enable the unit at startup or create a persistent file in /etc.

1. Establish five ordinary HTTP GET latencies for each existing product,
   current available memory/disk and swap counters. Check resources before
   and after the probes, then measure CPU idle/wait over a separate five-second
   quiet interval without issuing the HTTP probes. Retain the original
   resource and swap baseline for the entire observation. Require idle >=50%,
   I/O wait <=10%, available memory >=4GiB, disk >=20GiB, cumulative swap
   budgets of 16 MiB in and 4 MiB out (using host page size). Reject
   counter regressions. Print only sanitized aggregate resource measurements,
   including the specific failing resource condition if relevant.
2. Install only a temporary /run/systemd/system/ fund-raiser stage unit,
   exclusive root-owned mode 0644, plus separate control view. Verify
   systemd syntax on VPS, daemon-reload (manager unit definitions ONLY;
   no existing service restart) and effective identity, no drop-ins,
   static oneshot, limits and no restart. Privilege boundaries unchanged.
   Recheck the original cumulative resource budget before issuing approval.
3. Generate fresh private approval JSON (schema=1, fixed purpose, expiry
   current time + 180 seconds) as exclusive 0600 root-only file. Start
   the stage unit exactly once, never enable. Stage code makes one positive
   bounded public fixture lookup via the two approved HTTPS indexes and
   restricted Core, aggregate only; no private address inputs, submission
   or scans. Source continues to enforce 40s lookup / 72 Core / 28 index
   request bounds, plus 4 startup reads/denial; unit timeout 70s.
4. While start is running, sample the service cgroup memory, CPU, pids,
   OOM events and actual CPU/memory/pids limits. Abort on unexpected limits,
   loss of ordinary product HTTP or available memory <4GiB / disk <20GiB,
   >4 MiB cumulative swap-out or >16 MiB cumulative swap-in since the original
   pre-probe baseline, or 3 successive samples CPU idle <50% or I/O wait
   >10%, or 2 successive product latency excesses (>max(0.5s, 3x baseline
   median)). Sample intervals may exceed one second if the short HTTP
   checks are in progress; this is observation, not continuous or a
   production capacity/stress test. Observer bounded 78s plus checks;
   in-flight upstream Core work may not cancel immediately.
   Poll populated cgroups every 0.1s without shortening one-second host CPU
   intervals. Require at least one cgroup observation. Collect aggregate PASS line
   only from stage unit journal and expected dedicated UID, with validated
   strict schema and counts; never print raw log or addresses. Report
   measured memory/CPU as observed, not guaranteed absolute peak if the
   cgroup disappears or kernel peak metric is unavailable. No hard OS
   network egress allowlist asserted; pinned adapter allowlist only.
5. Regardless of outcome, create stop marker, revoke exact approval
   file, stop ONLY this unit (including after clean success), remove
   exact temporary unit file, daemon-reload and verify unloaded. If the
   stopped unit retains a failed flag, clear only that unit's flag after
   confirming zero main/control PIDs and no queued job. Remove only the
   exact diagnostic source, stop marker and owned control path. Approval/marker/stop independent
   cleanup steps; if stop/cleanup fails, retain stop marker where possible
   and stop for owner reconciliation, never retry automatically. Existing
   immutable release/runtime and reader backup/credential remain. Existing
   services and Core + restricted reader checked after; resource and
   product latency endpoints also rechecked, including a final cumulative
   resource report after these probes. No restart of Core/Retail/
   Professional/nginx. Root administrator concurrency, interruption or
   host failure may require manual cleanup; no atomic whole-operation
   guarantee. /run unit/control disappear at reboot; root-only approval
   may persist after abrupt failure but expires in 3 minutes.

A PASS demonstrates one bounded fixed public fixture, not completeness
of arbitrary address history, campaign recovery availability, or server
capacity. Any changed fixture, provider disagreement, timeout, invalid
response, or resource breach is an unavailable observation, no automatic
retry. No live activation or customer data in tests.

## Verification and next gate

8 focused synthetic tests passed: exact render with only bind addition,
approval schema, aggregate guard, private exclusive file, resource abort,
one mocked start with success/failure cleanup (no Core restart/enablement),
pinned helpers and effective-unit/drop-in guard. Local v257 substituted
executable/workdir systemd-analyze syntax check passed; actual v255 syntax,
namespace, credential delivery, cgroup behavior and private live fixture
await separate owner-authorized run. Existing full regtest workflow
automatically checks synthetic guards; does not execute real stage.
The prior repeated offline UI CI assertion is tracked for resolution
before public launch. No VPS command executed by preparation.

On owner approval and passing automated checks, supply one checksum-pinned
owner command containing five exact files: run-private-stage.py,
install-stage-release.py, install-private-runtime.py, install-core-reader.py,
core-reader-preparation.py. Stage helper independently verifies the pinned
runtime helper; reader helper verifies the pinned prep; no root download or
unreviewed latest source. No need for another VPS read-only round trip.
After one actual supervised observation, formally assess/close this phase;
proceed toward private production-shaped integration, independent security
review, small owner-operated physical end-to-end multi-deposit pilot,
and separate final deployment approval.

## Owner diagnostic and baseline correction — 20 December 2026

The owner authorized one supervised activation. Both checksum-verified
attempts at e00576c9 stopped at `shared-host-baseline-load`, before creating
the control directory, approval or temporary unit. No stage started. The
owner then reported 98–100% CPU idle over ordinary one-second samples,
6.6 GiB available memory, 99 GiB free disk, zero new swap and active
Core/Retail/nginx. Exact read-only diagnostic replicated the five double
HTTP checks three times: windows of 0.63, 0.53, 0.53 seconds, CPU idle
48.39%, 48.08%, 48.11%, I/O wait zero, memory 6729/6727/6728 MiB,
disk 98 GiB (integer floor), no new swap, resource checks true. The CPU
idle threshold was the sole observed failure, during the probe burst.
This is not evidence of sustained CPU pressure or an absolute capacity
guarantee. Separate quiet capacity measurement from the HTTP probes as
described above; no numerical limit or live observation guard is relaxed.
Regression tests cover the observed short-burst scenario and continued
refusal on sustained CPU, I/O, memory, disk or swap pressure. No further
actual VPS activation authorized by this correction alone; submit exact
new helper for owner review and use only after tests. No public deployment.

## Swap readback diagnostic and bounded correction — 20 December 2026

The owner approved corrected commit 17e519ba after both CI runs passed.
Actual checksum-pinned execution stopped at `shared-host-baseline-probe-resources`
before quiet measurement or temporary unit creation. The next owner read-only
diagnostic (three groups of ten HTTPS probes) observed available memory
7217/7206/7215 MiB, free disk 98 GiB, swap-in page deltas 63/23/34 and
swap-out deltas 0/0/0. This identifies the previous blanket zero-swap-counter
change rule as unnecessarily restrictive under ordinary readback activity;
the precise original failed sample was not printed. Developer proposes a
16 MiB cumulative swap-in allowance (approximately 0.4% of the 4 GiB required
available memory), measured using host page size, not a renewable per-sample
quota. Any new swap-out, counter regression, memory/disk breach, excess
swap-in, I/O/CPU pressure or latency breach remains an abort condition.
No change to host swap, Core, systemd limits, existing products or public
routes. Add sanitized report on resource rejection and final resource sample;
regression covers observed readbacks, exact budget and disallowed counter
changes. This deliberately revises only the blanket swap-in rule. Requires
owner approval and passing CI before another supervised start. No stage
has yet been activated.

## Tiny swap-write diagnostic and correction — 20 December 2026

After owner approval and passing automated checks, the checksum-verified
execution of 977e364e stopped at the pre-unit `shared-host-baseline-probe-resources`
guard. Sanitized evidence: 7180 MiB available memory, 92 GiB disk (integer
floor), memory/disk OK, 158 swap-in pages (632 KiB) within the 16 MiB budget,
two swap-out pages (8 KiB). Hence the zero-swap-out rule, not the available
memory or disk limits, stopped the test. No stage had started and no unit,
approval or control directory was created. Allow a strictly cumulative
4 MiB swap-out budget as well as the existing 16 MiB swap-in budget. Four MiB
is about 0.1% of the required 4 GiB available memory. This accommodates tiny
background writes while still rejecting counter regressions, larger paging,
memory/disk breach, and unchanged CPU/I/O/latency, cgroup and time guards.
Exact observed page deltas and budget edges covered by regression; include
both byte budgets in all resource reports. This is an explicit revision to
the earlier zero-out condition for private supervised testing only, not a
change to host memory or swap configuration. New owner approval and passing
automated checks required before one actual activation. No public deployment.

## Actual start, cleanup reconciliation and startup evidence — 20 December 2026

Owner-approved e280e778 passed the quiet baseline (96.57% CPU idle, 0.1% I/O
wait, 7228 MiB available, 98 GiB disk), one start attempted. The stage
process exited 1 after 0.497s with the generic fixed-stage unavailable
message, no positive fixture result. Original cleanup removed the approval
and retained the stop marker; systemd remained failed with main/control
PIDs both zero, so the exact temporary unit/control path were retained.
Existing Core/Retail/Professional health passed, final available memory
7214 MiB, 98 GiB disk, 15192 KiB cumulative swap-in, zero swap-out.
Owner then verified exact rendered unit SHA256, no pending job, no approval,
owned empty stop marker, reset only the failed unit, removed the verified
temporary unit, reloaded manager definitions, verified not-found, removed
the marker/directory, and reported `TEMPORARY FUNDRAISER CLEANUP PASS`, all
three existing services active. No unresolved temporary residue reported.

Correct supervisor cleanup to handle failed state only after stop, zero
PIDs and absence of a queued job. Preserve original failure label, and
sample populated cgroups promptly for sub-second processes. Keep immutable
installed 7F source and private runtime untouched. Add checksum-pinned
temporary `stage-diagnostics.mjs` as a Node preload, observing only fixed
startup identity/permission booleans, file metadata, count and last request
category/allowlisted Core method, HTTP status, safe error class and exit
code. It does not read credential contents or print arguments, addresses,
headers, URLs, response bodies or raw errors; wraps existing fetch calls
without altering request or response, never initiates a request itself.
Restrict emitted diagnostic to the stage journal, expected account UID,
exact key/type/enum schema. This diagnoses an early failure, not a claim to
have fixed its cause; no weakening of prior resource or security guards.
The one-shot remains read-only, no public service and no automatic retry.
Require review, passing CI and separately authorized actual stage run.

## Systemd credential access compatibility — 20 December 2026

Owner-approved run 9ca5c0cb passed the quiet baseline (98.6% idle, 0.1%
I/O wait, 6867 MiB available, 98 GiB free). The diagnostic reported both
credential files present, root-owned, regular, not group/world writable,
but not strictly private by mode bits; valid service context, expected
control directory, absent stop marker, exit 1, zero network requests.
Cleanup removed approval and temporary unit; Core/Retail/Professional
postcheck passed. Final 6863 MiB available, 98 GiB free, 660 KiB swap-in,
zero swap-out. The old approval and RPC credential checks reject the
apparent group-read bit even when it is a POSIX ACL mask. systemd documents
this behavior since v254 (upstream issue 29435); VPS runs v255. No
evidence of resource pressure or actual credential exposure.

For this one-shot only, generate two temporary read-only source overlays
from the verified immutable release bytes (exact replacements), plus a
hash-pinned credential access helper in the temporary control directory.
The ACL-aware exception requires the exact systemd directory and fixed
credential path, root-owned regular mode 0440 file, safe root-owned
directory, a read-only filesystem, and the actual POSIX ACL on the open
descriptor: root owner read, exactly the current service UID read, no
owning-group or other access, read-only mask. Ordinary credential checks
remain strict. Python standard library obtains bounded ACL metadata only;
no contents are copied, printed, chmodded or transferred. Original
release and reader configuration remain byte-identical; overlays are
visible only in the transient service mount namespace and removed during
cleanup. No changes to resource budgets, RPC methods or public endpoints.
Synthetic tests include forbidden group/other/extra-user ACLs, ordinary
paths, exact source and overlay verification, and real systemd
LoadCredential on disposable Ubuntu CI. Live compatibility and fixed
fixture results remain unverified pending passing CI and one owner-approved
supervised run. Future production release must integrate the credential
check explicitly rather than rely on these temporary staging overlays.

## Formal closure — 20 December 2026

Both GitHub workflows passed at commit 7fd15bc6c2017a92e459cf470a9400e735edbe85
(push 50668743104, PR 50668748671). Owner-operated checksum-verified
one-shot on the existing VPS: seven checksums OK; all guards met; exit 0;
9 outputs, 318987 sats, 43 Core calls, 21 index requests, 1949 ms lookup,
2638 ms total, complete=false (fixed public fixture only). Observed cgroup
limits, 41.29 MiB memory peak, 738.75 ms CPU, 6834 MiB minimum shared
available memory. Final 6874 MiB, 98 GiB free, 1468 KiB swap-in, zero
swap-out, resource checks passed. Temporary approval removed/unit unloaded;
Core/Retail/Professional postcheck passed. No writer, public route, Core
restart or funded pilot. Evidence recorded in PR #2 comment 7893090814.
Owner explicitly approved formal closure and Phase 7K preparation;
this does not authorize live installation or public deployment.
