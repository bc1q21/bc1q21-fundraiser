# Phase 7S — secure private operator integration (development rehearsal)

## Authority and impact

On 20 December 2026 Dale approved 7R closure and 7S development in draft
PR #2 (comment 7897981155). 7R's final commit d5a71f81483aa22c4b7c3cda9a0afdce23165804
passed all 141 JS and 74 Python tests, the exact standalone browser test and
both complete CI runs. No actual live owner campaign, approval installation,
credential delivery, VPS service start, restart, public route, transaction,
merge or deployment is permitted by this decision.

7S adds a non-executable development operator state machine and test-only
file/Unix-socket composition. The existing reviewed 7R offline UI additionally
displays the public enrollment descriptor (contract/funding addresses,
release date, public key and redeem script), not the recovery phrase.
This changes the standalone development HTML hash. It does not change any
installed 19-file private release, nginx, Retail, Professional, existing
independent recovery download, Core configuration, systemd units, approval
parser or submission coordinator. No real user data used. No external
network request is added to the offline page.

## End-to-end boundaries

1. Owner opens a separately built local file, generates a disposable backup,
   verifies its reimport and transfers only the public descriptor. The
   descriptor includes public key and redeem script (which may not yet be
   public on-chain), so keep it within the owner's private operator handoff.
   Neither the operator nor VPS needs the private backup or words. The test
   operator must never accept real keys, real funds or a live address query.
2. Independent fixture operator enrolls one purpose and one exact campaign:
   canonical P2WPKH funding address, P2SH contract, native SegWit destination,
   future date/CLTV script commitment, contribution and fee ceiling. Enrollment
   verifies the public point and derived redeem script/address pair.
   No arbitrary RPC, path, external host, real approval or generic proxy.
3. Public read request is validated against the precise enrollment, schema,
   request ID, timestamp and bounded operation count. Each ID is consumed
   before service delivery. Only enrolled funding/release window, tip and
   after-attempt exact funding receipt permitted. Two identical recent
   verified windows required before inspection; a failed window clears prior
   windows. Operator checks recent scope independently of browser review.
4. File exchange rehearsal uses fixed names in freshly generated private
   disposable directories and strict canonical compact/pretty JSON.
   Non-overwriting files, bounded reads, regular single-link current-owner
   0600 file/0700 dir, no-follow, nonblocking open and before/after metadata
   checks; no caller-selected live paths. This is a test-only spool, not
   a privileged inbox implementation. Same-UID hostile concurrency is not
   a trust boundary. Owner transport authenticity not proven by JSON.
5. Operator independently decodes canonical signed bytes, checks digest,
   txid, input outpoints and decoded parents, source script, transaction
   version, sequence, witness/redeem signing shape and SIGHASH_ALL flag,
   CLTV maturity, exact initial contract and 1000-sat setup fee, return
   change or single enrolled release destination, and recomputes actual
   mining fee from the verified parents. No confidence in a claimed fee or
   hash alone. This is a policy/shape check, not independent consensus
   signature/mempool validation; the reviewed engine and eventual Core
   preflight remain necessary. Coverage is still incomplete.
6. Operator displays a summary, not an approval credential. Separately
   approved exact preflight decision and independently armed simulated writer
   permission/mock approval required. Existing pilot parser checks exact
   bytes/txid/fee and expires; existing submission coordinator checks actual
   readiness, decoder and testmempoolaccept. Public packet by itself is not
   authorization. A second exact, distinct simulated submit decision is
   required, and the operator never auto-retries a submitted/uncertain
   attempt. The real durable marker implementation is used in disposable
   state; it is not cleared even on simulated accepted response. A separate
   fixture session is used for the later release; no marker reset is tested
   as authorized on production.
7. Existing owner socket server exercised over an actual 0600 Unix socket
   inside a disposable 0700 directory, with explicit fixture candidate and
   no TCP fallback. Actual local environment denies AF_UNIX, so local
   tests use an in-process fixture only; GitHub Actions separately requires
   actual Unix socket and the standalone Chrome file-to-socket-to-preflight
   workflow. No network/API call from browser. The fixture alone simulates
   broadcast; the actual browser test stops at synthetic preflight.

## Remaining production gates

In the fixture, the simulated writer also rejects an internal readiness
anchor different from the signed review tip. Independent pre/post tip
probes alone do not constitute an atomic guarantee: the installed immutable
coordinator currently compares its own preflight/broadcast anchor but does
not take the owner's reviewed anchor as an independently bound root approval
field. Before live operation, review and implement an exact internal
owner-reviewed anchor binding; account for chain changes between readiness
and actual send and fail-closed uncertainty. Review a real operator-managed
authenticated handoff, safe unprivileged-to-root staging, per-session
permissions, exact root-issued approval process, timing/resource limits,
interruption cleanup/reconciliation and actual VPS deployment gate. No
real socket client path or credential writer/installer is supplied in 7S.
The marker is a scope label, not a cryptographic network or authentication
boundary. Downloaded private fixture backups remain until manually deleted.

Physical owner acceptance may be conducted with disposable fixture data only
after a separately scoped authorization. Do not supply an actual recovery
file, address or transaction to a rehearsal. No need for SSH during 7S.

## Verification commands

- node --test tests/owner-private-operator.test.mjs
- BC1Q21_REQUIRE_FIXTURE_UNIX=1 node --test tests/owner-private-operator.test.mjs
  (required on GitHub runner, fails if no Unix socket)
- node tests/run-owner-pilot-rehearsal.mjs (requires actual Chrome and Unix
  socket; exact offline file, actual backup reimport and public handoff,
  independent operator inspection and explicitly approved synthetic preflight)
- node --test tests/*.test.mjs; python3 -B -m unittest discover -s tests -p 'test_*.py'
- Full existing CI suite including real systemd, isolated Bitcoin Core/nginx,
  and fixed public-fixture compatibility probes.
