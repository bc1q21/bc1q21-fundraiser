# Phase 6a — read-only positive mainnet validation and release preparation

Owner approved Phase 6 after Phase 5f. Use existing infrastructure first;
do not purchase, install or synchronize another node. No mainnet signing,
funding, broadcast, deployment, merge, wallet access, production changes,
arbitrary RPC, full UTXO-set scan or access to the personal Start9 node is
authorized by this phase. Existing Retail and Professional stay untouched.

## Positive public fixture

Prior probes proved only that the public APIs responded and that an empty
synthetic address could be queried. Test a real nonempty historical P2SH
public example now: all-zero 20-byte script hash, address
31h1vYVSYuKP6AhS86fbRdMw9XHieotbST, script a914 + 20 zero bytes + 87.
This is a documented public address example, not a bc1q21 customer,
recipient, private wallet or donation destination. **Never send Bitcoin to
it.** No private key/preimage is known or sought; no attempt to spend.
The fixed public address is independently derived from the vendor address
encoder, and fixed; the QA tool accepts no other address, runtime URL or
credentials. References:
- https://blockstream.info/address/31h1vYVSYuKP6AhS86fbRdMw9XHieotbST
- https://bitcoin.stackexchange.com/questions/89554/how-does-one-prove-that-they-sent-bitcoins-to-an-unspendable-wallet-proof-of-bu/89556

Using the two existing fixed HTTPS clients, require nonempty confirmed-only
lists of <=16 outputs, reconcile address counts/values against reported
statistics, no pending activity, equal stable tips and exact sorted rows
before/after. Obtain raw historical parent from each index once per
distinct txid; reject different bytes, malformed data, wrong decoded
txid/script/value or missing vout. Reuse pinned Bitcoin parser; test the
positive branch and adversarial data using local serialized transactions.
One request limit (12 base + 2 per distinct parent, max 44); 60s deadline,
HTTP errors and 429 rate limits fail closed, no automatic retries; ~600ms spacing between
distinct parent requests. Explicit CI push-only public probe step,
nonrequired for the deterministic tests; actual log must be examined.
Reports only public fixture txids/vouts/amounts/block anchors and aggregate
values, not customer data. Crucially it never asserts Core verification or
complete coverage and cannot reach any signing path. The fixture may change
or either service become unavailable: defer rather than call it empty.

## Existing VPS verification (operator-assisted; not a full-set scan)

After a successful positive probe, review the fixed public outpoint
evidence. Ask owner to use their existing SSH session as Dale. Obtain
before/after getblockchaininfo and, for the known small fixture only,
gettxout(txid,vout,true) and getblockhash(height); verify public script,
exact sats, confirmed height and block hash, synchronized main chain,
same Core anchor across replies. If the node tip has advanced from the
public observation, check its best-chain block at the earlier observed
height and ensure each output is still present; record timing and refresh
if relevant. This is bounded point lookup (no index creation, wallet
loading/import, RPC credentials disclosure, transaction submission,
server files or configuration, CPU-intensive scan or external service
calls from production). A read-only check of an old raw parent with
explicit block hash may be considered if useful; pruned parent retrieval
can legitimately fail. No user-facing service change. Stop if a check
fails, the owner declines or operational health changes; do not retry
automatically.

Reference:
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/getblockhash/

Even exact positive point verification establishes only what was reported
and remained unspent at that time, NOT independent enumeration of all
possible outputs. If that additional evidence is necessary before launch,
seek separate owner permission for a local read-only query of an existing
ready Electrs service on Start9, using the public fixture only (not a node
resync, wallet query, remote RPC or production dependency). No heavy full
scan on living infrastructure. Retain earlier isolated full-scan plan as
a fallback only; no new server expense without approval.

## Release security preparation and decision boundary

- Keep proof of completeness separate from proof of individual validity.
  Two explorers plus per-output Core checks improve detection, not proof
  of absence of missing deposits. Both can fail together, and both see the
  queried public address and originating service IP. No hidden fallback
  to one provider or zero balance. No public mainnet address-discovery or
  transaction-submission endpoint exists yet; all connected browser/node
  RPC and broadcast endpoints remain regtest-only.
- Proposed future release policy for review: claim a clearly labelled
  set of verified confirmed inputs, never claim that a partial view is an
  exhaustive balance, and explicitly prompt rechecking/reclaiming later
  deposits; if independent complete coverage is required, establish a
  trustworthy enumeration source. Review whether imperfect explorer
  agreement and rate limits can responsibly support large fundraisers.
  Do not relax the signing gate, change contract keys/fees, or expose
  mainnet signing based on this read-only test. A read-only successful
  fixture test is not a real-money pilot.
- Security checklist before testnet/real-money pilot and release:
  threat-model public API omission/outage/inconsistent tips, load/rate
  limits and privacy; review all browser data/cleanup and private backup
  flow, dependency pins, transitive module integrity and deployment hashes;
  independently verify no operator has access to words, campaign media or
  signing keys, and recovery works without bc1q21; double-check fee/date,
  organizer/beneficiary handover and disclosures. Conduct independent human
  security review, actual physical smartphone end-to-end test, separate
  owner-approved limited mainnet pilot and production-gate verification.
  No public hosting of campaign data, no change to fee policy, branding or
  Retail/Professional. External security review is not replaced by CI.

This phase provides a no-new-infrastructure route for evidence gathering.
It does not authorize production or represent the complete Phase 6 closure.
