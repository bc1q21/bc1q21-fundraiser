# Phase 3a — contract and address-wide claim planning (development only)

Status: initial tested foundation, not a working wallet or a release candidate.
Specification: bc1q21 Fundraiser Product Specification v1.1 (2026-12-18).
Foundation main: 102a2e6e6aab6d648f8f32457b8686817dc816c6.
Retail baseline inspected read-only: bc1q21/bc1q21 @ e0dc9a47bb8aa08f079d913edc699078c11ab22e.

## Findings and proposed design

| Retail file | Reviewed behavior | Fundraiser decision |
|---|---|---|
| Frontend/CryptoManager.js | Per-output key at m/84'/0'/0'/1/{index}; minimally encoded absolute CLTV script | Use one distinct campaign mnemonic, index 0, same P2SH CLTV form and UTC date convention; address and actual key verification still to be implemented |
| Frontend/gift/gift-h08.js | refreshSpentStatuses filters utxos to original funding txid, vout and amount; releaseReady signs selected cached inputs | Reconcile **all current unspent outpoints** of one contract; do not depend on original funding tx or fee record |
| Frontend/gift/gift-h08.js | signCltvReleaseTx uses retail Coinbin signhodl, SIGHASH_ALL, and RBF sequence | Reuse only reviewed pinned libraries after validating signatures, fee bounds and actual raw prevouts |
| Frontend/TransactionManager.js | Local funding signing and release helpers | Review funding flow and local signing separately before integration |
| Frontend/SchedulePlanner.js | One-date service fee = 1,000 sats | One setup fee only; proposed 10,000 sats actually in the contract, plus service fee and initial miner fee |
| Frontend/service-fee-address.js | Retail service fee address is a separate source file | Do not hardcode or copy production fee address in this prototype; verify exact authorized address during funding integration |

The decoded public-key script format in the December 17 recovery supports this
choice. The same experiment demonstrated six additional deposits remained
after the original output was claimed. The manual recovery succeeded. Preserve
Retail's current behavior; there is no reason to change it for Fundraiser.

Reference consensus specifications: [BIP65](https://bips.dev/65/) (CLTV), [BIP113](https://bips.dev/113/) (median-time-past finality). The proposed initial design retains the audited retail upper date of 2038-01-18, supports timestamp-type locks, and plans non-final input sequences. Maturity requires the chain median time to be strictly later than nLockTime, not simply the user's clock or midnight.

## What is implemented

- An isolated, dependency-free browser-compatible module which only handles
  public data: strict UTC date parsing, retail CLTV redeem-script encoding,
  initial fee arithmetic, median-time gating, address-output reconciliation,
  and deterministic release planning.
- All confirmed economic outpoints in a supplied fresh complete snapshot are
  considered, regardless of original gift creation transaction. Unconfirmed
  deposits remain explicitly pending.
- Reconcile each listed outpoint with supplied decoded parent-output records,
  checking matching txid, vout, amount and expected P2SH script; reject
  mismatches, duplicate, unknown, stale/incomplete inputs.
- Conservative draft batching: maximum 500 inputs (estimated 80,050 vbytes);
  160 bytes/input and 50-byte base bound for this legacy P2SH-to-P2WPKH shape.
  Cap total user-approved estimated fees, disclose every deferred output and
  preserve satoshi totals; never include an extra bc1q21 release fee.
- An empty result means no eligible confirmed outputs in the supplied
  snapshot, not that the contract has permanently closed.
- Initial planner limits are provisional: same retail date ceiling,
  P2WPKH-only destination script, integer fee rate 1–1,000 sat/vB, 1,000-sat
  conservative minimum batch net. Economic/dust/batching policy and fee-rate
  bounds require review before launch; high fees, dust and unusual tails may
  defer funds and must be clearly disclosed.

## Security boundary — deliberately no signing

The module accepts **caller-supplied** decoded prevout fields. This verifies
reconciliation logic only, not the actual txid hash, raw parent transaction,
address encoding, current consensus or completeness of any provider's data.
The signer must not trust these assertions blindly. A future adapter must:

1. Generate a unique BIP39 mnemonic using secure browser entropy and derive,
   validate and verify the matching secp256k1 public key, exact script and
   P2SH address using reviewed pinned retail libraries. Retain the complete
   independent recovery package; strict date validation also checks the
   user's selected future date in the creation interface.
2. Fetch authoritative address-wide UTXOs and raw parent transactions; decode
   each independently, recompute its txid excluding witness, check every
   vout/value/script and confirm unspent status and confirmation state.
   Validate the chain tip/median time, reject stale and inconsistent queries,
   and re-query before signing to handle reorgs, conflicts, and late deposits.
3. Validate user-controlled destination address against the intended network
   and its exact script. Obtain explicit approval for the selected inputs,
   maximum fee, destination and net amount. Use SIGHASH_ALL and non-final
   sequence for each CLTV input; verify the serialized transaction shape,
   exact signed bytes, output and actual fee/vsize and signatures before
   any broadcast. Check policy/consensus with Bitcoin Core testmempoolaccept.
   For large sweeps, approve batches and reconcile again between them.
4. Validate initial funding and one-time service fee independently, without
   restricting future recovery by funding/fee records; later deposits and
   repeat claims remain possible.
5. Implement independent recovery outside the bc1q21 service; validate full
   lifecycle on regtest using synthetic test funds before any separately
   authorized mainnet pilot. Browser and server privacy tests are launch
   blockers.

No secrets, recovery phrases, real wallet addresses/txids, network requests,
persistent storage, analytics, hosted campaign content, funding, signing or
broadcast code are included. The known public curve-generator point used in
the tests is for synthetic fixtures only; it must never be used for real funds.

## Impact assessment

- Only the new Fundraiser branch is affected. Retail and Professional are
  read-only baselines. No existing behavior, live site, DNS, Nginx, server,
  production workflow, fee address or environment settings have changed.
- This PR contains no imported cryptographic libraries or dependencies.
  Script/data checks are independently testable, not proof of security of
  a real wallet. No exposure of secrets or production data is introduced.
- No production deployment workflow or credentials. Merge of this code
  would not deploy anything.

## Regression evidence

Executed: `node --test tests/*.test.mjs` under Node v24.24.0.
**13 tests passed, 0 failed.** Cases include the synthetic 75,299-sat
six-deposit recovery regression with original outpoint absent, initial deposit
plus subsequent deposits, repeat claim, pending outputs, duplicate records,
wrong script/amount, stale snapshot, strict maturity boundary, fee caps,
uneconomic outputs, 1,201-input batching, and refreshed snapshots.

Browser smoke fixture included at tests/browser-smoke.html. Attempted local
Chromium headless test; the launcher exists but the chromium executable
is missing. **Not run / not passed.** Run in a real browser from a local
test server before Phase 3 closure. This is a synthetic fixture, not a
wallet and needs no real recovery words.

Bitcoin Core regtest: bitcoind/bitcoin-cli not installed in this environment.
**Not run / not passed.** The subsequent lifecycle harness must cover
creation, early spend rejection, maturity, multiple independent deposits,
repeat and late deposits, batch limits, network fees, reorg/conflict/retry
and recovery using only the saved recovery package. Also exercise signed
transaction acceptance independently. Production deployment remains disabled.
