# Phase 7F — production staging preparation, development only

The owner accepted Phase 7E subject to its final automated checks and
authorized proceeding with 7F on the separate draft branch. Reconciled
7E commit: a27d618430c5bb5fb4ac2fa4348d2ea327c1a472; both full CI checks
succeeded (50552016486 and 50552020026), 7E closed. Nothing here is
permission to install, restart, merge, deploy, activate a live writer,
make a payment, expose a public route or use an additional node. The
shared VPS, Retail and Professional remain unchanged.

## Narrow first stage

Use the existing synchronized pruned Bitcoin Core and two fixed public
index providers. The first actual VPS experiment, when separately
authorized, shall be a **manual read-only one-shot**, not a web service.
It performs one positive, bounded lookup of the existing documented
all-zero P2SH public test fixture, verifies the reported confirmed
outputs against Core, and prints only aggregate counts, sats, timing and
request counts (no addresses, txids, private credentials or raw parents).
No user/campaign identifier input, customer information, browser,
listener, signing, preflight, broadcast, wallet or scan. No writer
credential is provisioned in this first stage. No automatic retry,
service enablement or boot startup. No new nginx route, DNS or firewall
change is needed. Common omission by both providers remains possible.

New `server/fixed-stage-probe.mjs` uses the existing read-only verified
window, not a new consensus implementation. Exact fixed address/script,
positive bounded results only (1–16 fully verified reported confirmed
outputs, no deferred/pending), two-provider agreement and consistent
validated Core observations. A changed/empty/oversize or disagreeing
fixture is unavailable, never a zero-balance result. One lookup with
up to 72 Core calls and 28 index GETs, nominal 40 s lookup deadline
plus startup transport checks (3 Core readiness calls and one harmless
getnetworkinfo denial probe; 76 Core requests total maximum). Each RPC
timeout 5 s; provider timeout and byte bounds retained; systemd
TimeoutStartSec=70s terminates stalled one-shot startup. In-flight Core
work may not cancel when the process stops. Counts in the aggregate
exclude startup checks; totalElapsedMs includes startup. No proof of
uniform completeness/availability or production throughput.

`tools/run-fixed-mainnet-stage.mjs` requires exact invocation argument,
Node major 24 (exact patch and binary hash to be pinned separately),
dedicated non-root systemd identity and fixed credential directory,
private approval credential with exact schema/purpose and a maximum
five-minute expiry, root-owned control directory (not group/world
writable), absent stop marker, separately provisioned reader credential
and actual Core readiness/negative permission probe. Any check failure
prints a fixed failure and exits; no automatic retry. Approval is
short-lived, not a cryptographic authorization or a single-use token;
systemd service start remains owner-controlled and approval must be
removed after use. A root operator can create the stop marker and stop
only this unit; systemd credentials are snapshots during the run.
No app/customer state is written; ordinary systemd logs retain aggregate
results and operational timestamps, not wallet or campaign data.

Review-only unit
`infrastructure/production-candidate/bc1q21-fundraiser-stage.service.review`
is not installed or called in tests. Unprivileged dedicated user,
read-only release/runtime path, no [Install], separate LoadCredential
sources, CPUQuota=25%, CPUWeight=25, MemoryHigh=192M/MemoryMax=256M,
Node heap=128 MiB, TasksMax=32, LimitNOFILE=128, private tmp/devices,
strict filesystem and kernel protections, explicit timeout, Restart=no.
No hard OS network egress allowlist is claimed: process adapters restrict
expected destinations; actual egress and DNS/TLS policy must be reviewed
before a live stage. Limits apply to the new service, NOT Core's CPU/I/O.
Systemd unit verification performed locally with only the executable and
release paths substituted to existing local paths; actual enforcement,
VPS user/filesystem/credentials and effective version await staging.

## Owner approval sequence (not an installation script)

1. Complete automated tests; retain exact immutable commit/hash and
   build/file manifest. Verify no unrelated changes, no action invoking
   the stage, no main/production workflow changes. Confirm actual
   `bitcoind` version and effective auth configuration; check dedicated
   paths/account/unit names are unused, architecture, OS/systemd and
   Node runtime availability. User reported Node unavailable on PATH;
   do not change global runtime or install systemwide dependencies.
2. Separate approval for private runtime/release preparation only. Pin
   exact supported Node 24 LTS binary for actual architecture. Source
   from official exact-version archive; verify signed SHASUMS256 against
   independently checked authorized release keys, then verify archive and
   staged executable digests. Do not substitute latest URL or unverified
   checksum alone; verify root-owned non-writable runtime and source
   tree, no npm installation required by this probe. Review exact
   manifests and systemd syntax on VPS before executing anything. Current
   local Node 24.24.0 is a test runtime, not an installed or pinned VPS
   runtime. No installation performed.
3. Separate approval for Core config change and small maintenance window.
   Reconfirm 7E inventory; backup exact current config with owner-only
   permissions, verified hashes, paths/ownership/modes and rollback
   plan. Generate new reader-only rpcauth/password locally; never print
   secrets in chat, logs or argv; use root-only credential file with
   exact format expected by the transport. Retain existing credentials,
   bind, network, pruning and all existing options. Restrict the new role
   to exact CORE_READ_METHODS. Existing no-whitelist/no-explicit-default
   observation suggests an explicit default=0 preserves existing access,
   ONLY after reconfirmation of effective config and policy. No writer
   credential, no wildcard methods, no public RPC. Core restart only
   after its own owner approval. Verify old callers and admin access,
   actual restrictive reader allowlist (negative probes cannot prove
   every rule), stable validated chain and independent product health.
4. Separate approval for one supervised run. Root-controlled stage unit
   is manually installed/loaded only after file/hash/mode verification;
   do not enable. Root-approved short-lived approval credential generated
   locally, no extra fields; stop marker controls immediately when
   observed. The systemd file's fixed paths must agree with source
   and actual service account. Run at most once per approval; no
   automatic retries. Remove approval and stop unit after observation.
   No new HTTP route or actual mainnet writer. Stage does not fund or
   claim a real gift.
5. Record sanitized evidence, measured limits, exact Core config and
   product health continuity privately. Review any failure; do not
   increase budgets or retry as a reflex. Only then separately propose
   a production-shaped private integration (including submission guard,
   public abuse review and exact deployment/rollback). Independent
   security review, physical real-device lifecycle and later owner-
   approved limited real-value pilot remain mandatory.

## Conservative live measurement protocol (proposed; not executed)

Before approved changes and immediately before the probe, capture five
ordinary unauthenticated HTTPS GET status/latencies for Retail and
Professional on their correct public origins; avoid extra load. Both
must return 200, check exact approved existing artifact baselines with
their own established operator verification procedures as applicable.
Also record CPU idle/I/O wait and swap-in/out via spaced vmstat samples,
MemAvailable, disk free, Core synch/chainstate and service status. Repeat
lightweight health and resource checks during and after the bounded
probe with the owner watching. Avoid broad stress testing and scans.
Confirm actual cgroup settings and peak measured service memory/CPU;
no unrelated traffic identifiers or raw credentials in shared evidence.

Initial conservative abort proposals (review against current baseline
before the run): immediately stop on health/status/TLS error, Core
unsynchronized/invalid, unavailable credential/authorization, unexpected
egress or file writes, OOM, new swapping, available memory below 4 GiB,
or disk free below 20 GiB. Stop if CPU idle below 50% or I/O wait above
10% for 3 consecutive 1-second samples; stop if either product latency
exceeds max(0.5 s, 3× its own baseline median) on two successive checks.
Any 40 s lookup deadline or 70 s unit timeout, budget breach, source
disagreement or incomplete reported fixture causes failure/no retry.
These are trial limits, not SLOs or production capacity measurements.

## Rollback and verification

During the probe: revoke approval, create stop marker, stop only the
dedicated stage unit, confirm no remaining stage process, remove only its
approval/temporary activation. Never stop an existing product or node as
a reflex to a stage lookup failure. Retain non-sensitive diagnostics.
If separately approved changes to Core config are responsible, use
verified exact private pre-change backup, review restoration, owner
approve any necessary restart, and verify full Core/old caller/Retail/
Professional health. Keep failed rollout blocked until independently
reconciled. No nginx edits in first stage so none to revert; later route
rollback requires its own exact config/inheritance review. Do not
destroy evidence or blindly clear safety marker from prior write design.

## Verification scope

Five new synthetic tests: positive fixed-fixture aggregate only; no
approval/stop/wrong address/invalid chain/disagreement; wrong script,
mid-run stop and empty fixture; bounded approval; local unit/CLI guard.
Existing tests remain. The actual mainnet CLI invocation was NOT executed
with approval/credentials. Tests use synthetic RPC/provider responses,
and verify early rejection of an invocation without its required flag. Existing
actual Core regtest and mounted nginx/browser workflows remain unchanged.
No VPS execution, live writer, runtime installation or measured live
resource usage. Prior read-only public fixture result is historical, not
independent proof of all current outputs.

References (checked for design, not live installations):
- https://nodejs.org/en/download/archive/v24
- https://nodejs.org/download/release/latest-v24.x/
- https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html
- https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html
- [Reconciled infrastructure review](../infrastructure/production-candidate/deployment-review.md)


## Formal Phase 7F closure

Owner explicitly approved closure and Phase 7G private runtime preparation.
Both full CI suites passed at exact commit
327f1c7ba4589246c4a4de9d26f61c15fd24a96a
([push](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50552583641),
[PR](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50552589133)).
124 JavaScript tests, five inventory tests, local substituted-path unit
syntax and pinned libraries passed. Phase 7F closed as preparation only.
No actual runtime installation, funded pilot, server change, merge or
deployment occurred.
