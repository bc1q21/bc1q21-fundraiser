# Phase 7P — bounded private reader activation preparation and owner readback

20 December 2026: Dale approved formal closure of 7O and preparation of
7P, not actual unit activation. Successful owner 7N immutable installation
and 7O restricted submitter installation/restart are recorded on draft
PR #2. The exact 7M source release (19 files) and both RPC roles are now on
the existing VPS. No changes to that release, either review unit, Core
config, credentials, production products, or deployment workflow in 7P.

## Selected private transport, no new listener

For the first physical owner acceptance, use an explicit offline
readback handoff: the owner invokes a short supervised reader-only
observation over the already reviewed Unix socket, then copies the single
`OWNER_PUBLIC_READBACK` line into the generated standalone review HTML.
It contains a fixed public fixture identifier, chain anchor, count and
integer satoshi total; no raw transaction data, secret, UTXO list or
recovery package. Deliberately not a signing-compatible snapshot.
No public nginx, remote HTTP/TCP listener, socket permission relaxation,
SSH forwarding or persistent sudoers grant; no extra node/VPS. Browser
has no network, file upload, wallet or signing code, third-party scripts,
accounts, persistence or analytics. Hash-only inline script/style CSP;
exact schema and value bounds, textContent only; rejection clears prior
readback and input, explicit clear and best-effort page lifecycle cleanup.
This demonstrates a physical browser public readback only. It does not
authenticate a pasted aggregate cryptographically, prove completeness,
test the owner's actual campaign, enable a real browser signing workflow
or represent a live connection. Full owner-only browser request/response
transport (including owner-specific public snapshots and signed-transaction
handoff bound to exact manual pilot approval) remains a separately reviewed
integration. Prefer offline public-only file/command handoff before adding
any listener or remote route. No real-value approval is implied.

Build `node tools/build-private-reader-readback.mjs <new-output.html>` from
the exact reviewed source. The generated document can be opened locally
on the owner's laptop, no running node or Python needed for the review.
A physical acceptance will be requested after separate approval of the
actual supervised observation.

## Exact owner-operated activation preparation

`tools/run-private-reader-observation.py` uses the already reviewed
SHA256-pinned 7M private release installer, submitter helper (with its
pinned previous reader/config helpers) and 7J resource helper. Verify
all helper files against the exact development commit before any
owner-approved invocation. Require owner sudo and explicit
`--owner-approved-one-private-reader-observation`. No other action,
user-supplied socket path, address, payload, credential or unit.

Prechecks: pinned runtime, exact original stage and private trees, service
identity, inventory assumptions, root-only credential directory, exact
post-7O config reconstituted from the post-reader backup and current writer
credential plus state digests; validate existing reader and writer probes
without any actual transaction, existing synchronized pruned mainnet,
legacy RPC, Retail/Professional, no private activation/safety marker or
Core job, no unit/drop-in/manager-reload collisions. Reuse approved 7J
CPU/IO, memory, disk, swap and product-latency budgets.

Only the immutable **reader** review unit is temporarily copied to
`/run/systemd/system/bc1q21-fundraiser-private.service`; no unit changes
or overlays, only root-owned 0755 control directory and zero-byte
root:root 0444 permit-read. Never permit writes or load submitter or
pilot approval into this unit. No StateDirectory. Exact review digest,
syntax, effective critical unit fields, no drop-ins, and actual cgroup
limits checked. One controlled systemd start, no retry. Verify socket
and directory 0700, owned by locked service identity. Root-only
AF_UNIX HTTP client sends exactly tip {}, release-window with fixed
public P2SH fixture and empty malformed preflight {} (route must reject
400, contains no transaction), no generic proxy, no raw logs. Confirm
consistent mainnet tip and Core-corroborated bounded positive outputs
(1–16, no pending/deferred, no duplicate, explicit incomplete coverage).
Fail closed if the public fixture changed, a block arrives between
requests, providers disagree, or resource limits fail. During lookup
measure actual cgroup and retain 7J shared resource thresholds.
Revoke positive permit and demonstrate tip denied 503, stop and unload
unit, exact cleanup of only newly created control/unit files, systemd
removes runtime socket directory. Verify no new state/safety paths and
re-run both role and product checks, hashes, and host resource checks.
Print aggregate only after successful cleanup and postchecks. Existing
root-only backups and credentials untouched. No restart/config change
to Core; no real transaction submitted. No automatic retry. On failure
or abnormal process interruption, stop and reconcile exact remaining
unit/control state before anything else; the unit retains its 900-second
systemd runtime limit and no automatic restart. No claim of atomic
cleanup across host failure/root concurrency. No independent review.

## Verification scope

Local 137 JS + 74 Python tests passed. The focused new tests exercise
exact post-submitter config, immutable reader selection, positive
aggregate/rejections, strict fixed operation allowlist, and mocked
cleanup on both success and probe failure. Browser HTML generated
locally; real Chromium executable is absent in local sandbox, so actual
browser execution is pending GitHub runner. GitHub CI adds the actual
offline browser handoff from a disposable profile with a synthetic
public aggregate, rejection, cleared input and no page network requests;
extends existing real systemd synthetic test to use the new Unix HTTP
client directly. No real VPS observation in development. Existing
regtest/browser/public-fixture regression workflow retained unchanged
apart from new checks. All 7P live execution still separately approved.

Initial GitHub real systemd and Unix-client checks passed; the new browser
launcher failed to produce DevToolsActivePort before navigation. Correct the
disposable profile setup, first-run flags and startup timeout only; do not
change the reader, readback application, assertions or network policy.
