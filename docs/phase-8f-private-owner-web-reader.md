# Phase 8F-B — private owner browser integration, increment 1 (read-only)

## Checkpoint

The owner's second 8F-A run on 23 December 2026 returned
`PHASE_8F_A_READINESS_PASS`. The first run failed the transient
resource guard; the successful repeat had 98.89% idle CPU, 0% I/O wait,
6,522 MiB available memory, 98 GiB free and no observed swap activity.
The baseline passed for the retained pilot evidence, V1/V2/runtime
and role policy, synced/validated Core, Retail, Professional, retired
routes and the tentative namespace/port. No server change or spend
was performed by that gate. The pinned 8F-A draft commit's CI passed.
The owner approved proceeding with 8F-B.

## Scope of this increment

A separate private web reader, not a payment-enabled website or a
replacement customer UI. The accepted five-step Fundraiser preview and
its pinned dependencies are untouched. The temporary status document
does not display or accept recovery words, payment QR codes or private
keys. It cannot preflight or broadcast. The prior one-shot mainnet
funding/release services, markers, credentials and archive are untouched.

- Proposed dedicated HTTPS origin: `https://fundraiser.bc1q21.com`.
  DNS, certificate, nginx ownership, permanent URL policy and deployment
  approval are still required; no DNS change or public exposure here.
  Claim metadata in the fragment contains only the public CLTV
  address and release date. It is not an access credential. The
  actual beneficiary page is not served in this increment.
- Exact host and separately authenticated every route/asset; the
  gateway accepts an owner Basic credential containing a locally
  generated high-entropy random token, comparing its digest. Only
  the verifier digest is loaded as a systemd credential. No password
  or token should be included in a repository, QR, link, shell command
  history, transcript, or poster. Server-to-browser cache disabled,
  restrictive CSP, no analytics or third-party browser scripts.
  POST requires canonical Origin, same-origin fetch metadata, strict
  finite payload keys and bounded request/response sizes.
- Fixed loopback upstream port 18767, independent service identity,
  root-owned immutable runtime and release trees, read-only
  Core credential and resource caps; no writer credential or state
  directory. A root-owned runtime permit is required; observed
  revocation stops the process and cannot re-arm the running instance.
  Review-only service file; no installation or activation script.
- Existing restricted mainnet read adapter: validated chainstate,
  two corroborated index views plus Core verification of reported
  outputs, exact funding receipt, strict method/argument limits.
  This is intentionally not a completeness guarantee. The public
  indexes see public addresses queried by the server; no wallet seed
  or authentication credential is sent to them.
- Fee estimate: bounded, current requests to fixed mempool.space
  recommended and Blockstream Esplora fee-estimates endpoints; use
  the higher checked estimate rounded up, reject invalid,
  disagreeing or unavailable responses and enforce a 60-second
  local quote expiry. These sources are estimates, not proof of
  upstream cache age, actual fee acceptance or timing.
  Documentation: https://mempool.space/docs/api/rest and
  https://github.com/Blockstream/esplora/blob/master/API.md.
- Proposed private pilot policy (not production defaults or
  authorization): 10,000–20,000 sats contribution, 1,000 sats setup,
  up to 2,000 sats mining fee and one exact confirmed initial output
  funding the total. Partial/excess/multiple deposits stop rather
  than silently creating change or deducting money. One release batch
  of up to 100,000 sats / 25 verified inputs, both wall-clock and
  Core median-time-past maturity, no deferred known confirmed outputs.
  Independent recovery of out-of-policy deposits must be tested
  before showing a real payment QR. A later deposit is a distinct
  claim, not an automatic retry.

## Qualification and next gate

The unit is deliberately a review candidate. Before a private VPS
rollout, pin all files/dependencies and verify source/installation
permissions, exact runtime bytes and systemd credential ACL/mount
behavior on the actual host, DNS/TLS, loopback binding, server access
and error-log exclusions (including authorization headers), upstream
timeouts and rate limits, authorization failures at the actual edge,
all static asset headers and SRI, service shutdown, rollback and
neighboring product health. The web reader must not load Core's
submitter credential or access the prior operator state. Do not
restart Core or alter the prior role policy merely for this increment.

Local tests cover unauthorized requests, incorrect host/origin,
unexpected simulation data, request schema/route denial, disallowed
RPC parameters, permit revocation, local startup denial without
systemd credentials, quote limits/expiry, exact funding and mature
release policy against the existing engine with entirely synthetic
prevouts. No live Core, actual TLS proxy, physical wallet, browser
payment or deployment qualification is claimed here.

Remaining 8F-B implementation: bind the approved customer UI to a
distinct authenticated browser build; establish an isolated writer
and durable transaction-specific approval/journal, guarding the exact
bytes, verified input set, output scripts and amounts, fee and tip,
authorization expiry and one attempted submission. Fail closed on
changed snapshots and ambiguous submission; reconcile exact outputs
without automatic rebroadcast. Add independent funding/late-deposit
recovery and full disposable Core regtest, browser and mobile export
tests including credential and storage behavior. Then review immutable
deployment/rollback and obtain owner authorization for the private
mainnet rollout and subsequent exact capped payment tests. Do not
publish or link this candidate in public navigation.
