# Phase 3b — local contract signing and automated verification

**Development only. No production or mainnet approval.** Parent Phase 3a
commit 3fabe6072644ecb02d37448fa5707f1989df1011. Specification v1.1
and baseline described in docs/phase-3a-engine-baseline.md.

## Implementation and impact assessment

- Browser-compatible modules use the exact Retail BIP39, BIP32 and BTC
  signer bundles at bc1q21/bc1q21 commit
  e0dc9a47bb8aa08f079d913edc699078c11ab22e. Git blob IDs verified
  byte-for-byte against Retail. See vendor/README.md and SHA256SUMS.
  No external scripts, package installation, custom ECDSA implementation,
  backend calls, secret logging or persistence.
- Generate 128 bits of secure browser entropy for a twelve-word English
  BIP39 phrase. No BIP39 passphrase in v1; derivation m/84'/0'/0'/1/0
  matches Retail (mainnet and isolated regtest fixtures use the same path,
  different network encodings). Original words and precise recovery
  package are private values. Recovery validates the entire descriptor
  against independently derived keys, script and address. Clear mutable
  entropy/seed buffers and HDKey private data in finally blocks where
  possible. No guarantee of forensic erasure in JavaScript.
- Initial funding uses the Retail funding path m/84'/0'/0'/0/0 and
  P2WPKH inputs. Review the contract contribution, one 1,000-sat service
  payment, maximum mining fee and change. Conservative estimation, return
  change to funding address; reject dust-sized change and require revised
  funding amount. Production fee address is intentionally not embedded;
  configuration and UI must verify approved address and prevent accidental
  duplicate setup fees. No server-side activation/fee record.
- For all listed outputs, decode full raw parent, recompute txid
  without SegWit witness, check canonical round trip, outpoint, amount,
  contract script and caller-supplied state. Require fresh complete
  snapshot, known network and valid tip. Native SegWit P2WPKH destinations
  only in this draft; absolute timestamp maturity uses chain MTP.
- Bind signing to a complete reviewed plan, recomputed from the refreshed
  snapshot. A changed input/destination/net amount/fee invalidates approval.
  Sign only one approved batch at a time with SIGHASH_ALL, non-final
  sequence and exact locktime. The pinned signer supplies ECDSA and
  DER signatures; assemble precisely two pushes for the CLTV scriptSig,
  verify signatures, signed serialization, amounts, fees and size. Claim
  outputs contain only the intended recipient (no further service fee).
- Use one initial fee, not a fee per contribution. Contract remains
  recoverable independent of bc1q21 and fee history, including new
  deposits after maturity.
- No application deployment, workflow with production environment,
  server/DNS changes, production addresses, or changes to Retail or
  Professional. Test workflow only has contents:read and isolated
  GitHub-hosted runner; no checkout credentials persisted.

## Remaining constraints and safety boundaries

This is an engine and synthetic harness, **not a production-ready wallet**.
A caller can assert a fake chain snapshot, including its median time;
the engine alone cannot prove consensus, completeness or freshness.
A production blockchain adapter must query and reconcile authoritative
node data and revalidate it before signing and broadcast. Core's
testmempoolaccept is required before broadcast. No broadcast in the
browser engine. The test harness intentionally fabricates the maturity
assertion in one isolated *negative* test to prove that the actual Bitcoin
Core node rejects the pre-maturity signature regardless of the caller.
The test-only harness may broadcast only on its fresh regtest node.

Provisional limits: 500 inputs per release batch; conservative estimated
fee bound, minimum net 1,000 sats and integer fee rate; initial funding
uses one transaction, one fee output and change. Direct coinbase payments
are rejected in this draft; support or explicitly disclose that uncommon
case before launch, including coinbase maturity. Parent parser supports
versions accepted by the pinned retail library; unusual or unsupported
parent transactions must fail closed and remain independently recoverable.
No production blockchain adapter, public/recovery-file download UX,
explicit user-confirmation interface, proof of saved backup, or server
privacy policy integration yet. No production fee address, deployment
or mainnet testing authorized. Full independent security review,
mobile/browser and privacy acceptance testing remain launch blockers.

## Verification

Local: Node v24.24.0, 20/20 tests passed. Synthetic independent parents
include both witness and non-witness serialization. Six-input claim
signatures independently validated using Node OpenSSL ECDSA and separately
calculated hashes. Recovery tampering, wrong network, stale/changed
snapshot, fake funding raw hex/amount/script, altered output, duplicate
outpoints, maturity boundary, confirmation and repeat claim tested.
Synthetic funding verifies all outputs, one service fee, miner fee and
change. No real wallet data/words persisted.

Regtest harness: run `npm run test:regtest` with verified Bitcoin Core
bitcoind/bitcoin-cli binaries on PATH. Creates a separate temporary
datadir, fresh cookie-auth localhost RPC port, isolated non-listening
regtest chain, synthetic node wallet and fake funds. Starts and stops
its own node; never connects to production or a user's wallet. Tests
one initial funded transaction and fee, repeated independent donations
including a pending one, early rejection using actual Core policy,
maturity using setmocktime and mined blocks, seven-input claim with
independent recovery and exact miner fee, late deposit/repeat claim,
reorg/pending status and re-confirmation. Docs:
https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
and https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/.

Local Bitcoin Core execution is **blocked**: bitcoind and bitcoin-cli
not installed. Local Chromium execution remains blocked because the
launcher points to a missing executable. Browser smoke fixture exercises
actual browser-local generation, recovery and signing with synthetic
inputs. The isolated CI workflow is intended to run both tests. Do not
count either as passed until the recorded run actually succeeds.
CI pins Bitcoin Core 29.0 x86_64 Linux archive SHA256
a681e4f6ce524c338a105f214613605bac6c33d58c31dc5135bbc02bc458bb6c
corroborated against three published Guix builder checksum manifests
(fanquake, achow101, glozow). See
https://github.com/bitcoin-core/guix.sigs/tree/main/29.0.
The digest is pinned for repeatable offline-network regtest; individual
GPG signatures were not independently verified here. This is only a
CI test binary and not a production node recommendation.

Run evidence will be added after CI. A successful harness does not
close the broader production acceptance checklist.

## Verified CI results — 2026-12-18

Tested commit: b0f0933c8e631a0c1d338fa5a162c79a1c6d57f2.
The local runtime limitations described above were overcome using the
separate GitHub-hosted test runner. Both the pull-request run
[50360525196](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50360525196)
and push run
[50360524813](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50360524813)
completed with GitHub conclusion **success** on this exact commit.

Verified pull-request job 155361086404 log:
- All four vendored dependency checksum checks: OK.
- 20 tests, 20 passed, 0 failed (including independent OpenSSL verification).
- Actual headless browser smoke: PASS local creation, recovery, and three
  signed synthetic inputs. This is not yet a full network/persistence
  privacy audit or mobile-browser test.
- Pinned Core binary checksum: OK.
- Bitcoin Core isolated regtest: PASS locally signed initial 10,000-sat
  contract funding and single 1,000-sat fee; pending deposit and early
  rejection in Core; mature seven-input sweep, exact fee, independent
  reconstructed package; late/repeat claim, no second service fee, and
  one-block reorg with mempool-spent state retained, then reconfirmed.

All tested code and workflow files were verified against the committed
Git tree. No mainnet transaction was sent. This records closure of the
Phase 3b development increment; it does not authorize a merge or launch.
Phase 3 still needs the authoritative production snapshot/transport
adapter, standalone recovery UX and additional edge-case, privacy and
security review. In particular large-campaign planning was tested with
1,201 synthetic inputs; large-batch signed transaction acceptance in
actual Core is still outstanding. No automatic production deployment
exists. Owner approval remains required.

### Repeatability correction

The subsequent documentation-only rerun 50360827444 failed a test
asserting the service-fee address still held 1,000 sats. Its companion
run 50360820988 succeeded. The failed run passed initial funding, early
rejection, and the mature sweep. Investigation showed the same test
wallet owned the donor funds, fee address and recipient; its later
coin selection could spend its own received fee output. This was a
test-harness ownership mistake, not evidence of a second service
charge. Corrected the fixture to use a separate synthetic receiver
wallet, preventing donor coin selection from spending fee/beneficiary
outputs. Re-run the automated workflow on the corrected harness before
treating the repeatability issue as resolved.
