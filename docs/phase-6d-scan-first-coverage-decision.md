# Phase 6D — confirmed discovery without new infrastructure

## Scope and decision

Owner approval covers development and disposable regtest evidence only.
No changes to Retail, Professional, production, service fees, VPS or
Start9; no new hardware, node, address index, live funds, real mainnet
scan, merge or deployment approval. Phase 6C's verified-output browser
trial remains a provisional view, not proof of exhaustion.

An explorer list can be incomplete even if every returned output is
verified with Bitcoin Core and both explorers agree. A third explorer
does not prove absence of undiscovered outputs either. A synchronized
Bitcoin Core node can enumerate matching confirmed UTXOs using
`scantxoutset` even with pruning enabled. It searches chainstate, not
all historic raw blocks. One invocation can search multiple exact script
descriptors in the same pass. This is still expensive on mainnet; the
bounds below do not guarantee a small scan or safe production load.

**Recommendation:** keep the fast verified-output view explicitly
provisional; evaluate independent complete confirmed enumeration before
claiming that all eligible deposits have been found. Do not expose a
full-node scan to untrusted public requests. Use an independently
validated existing node (or independently maintained complete address
index) for reconciliation; if no safe path is demonstrated, escalate
the product decision to the owner rather than silently weakening the
agreed requirement. Separate fundraisers' results and approvals; never
combine their funds. Pending deposits and future deposits are different
from the confirmed snapshot. Money received after maturity remains
recoverable in a later manually approved release.

## Isolated evidence

New private regtest-only module, not routed or imported by the browser
or live relay. Explicit operator authorization and correct synchronized
chain; validate public addresses with Core, derive exact P2SH/P2WPKH
scripts, reject duplicates, check for active scan and execute a single
scan of multiple descriptors. Validate anchored height/hash, row count,
amount total, unique outpoints, script membership, raw parent txid,
output index, script, value, coinbase status, confirmation count and
live `gettxout(..., true)`. Reject pending spends and chain changes.
The result is all matching confirmed UTXOs at the checked chain anchor,
not all pending outputs, future deposits, or complete transaction
history. It uses the existing explicit confirmed-only review gate:
`confirmedComplete:true`, `complete:false`, `pendingCoverage:'not-checked'`.
Zero confirmed UTXOs is not a promise that no pending deposit exists.

Pruned parents may be absent locally. An explicitly approved test
adapter can obtain only an already independently discovered txid's
raw transaction from the two fixed provider paths, primary then backup.
Core independently checks the returned raw transaction's canonical
txid and exact matching output. No external address enumeration, receipt
of seed words, campaign material, persistence or arbitrary URLs. Raw
txid queries can still expose public transaction information and
correlation to a provider. Do not silently enable them in production.
If required raw data cannot be obtained or validated, fail the entire
batch; never report an incomplete set as complete confirmed coverage.
Callers retain private recovery backups and independently re-review,
refresh and preflight before signing/broadcasting.

Trial defaults: up to 8 addresses (hard max 16), 2,000 returned UTXOs,
500 distinct parent txids, 8 MB raw bytes/snapshot, 50 fallback requests,
180 s scan elapsed budget and 40 s verification elapsed budget.
One in-flight scan per instance; no automatic scan, retry or abort.
Limits are checked after Core returns its scan, not a bound on the
chainstate work or RPC response allocation. The RPC transport must
independently constrain wall time/response sizes and resource use.
A timeout does not prove Core stopped; operator checks status before
retrying. The prototype is not a production scheduler or API. No
capacity conclusions are implied by small disposable regtest data.

Acceptance: synthetic tests cover batches, independent enumeration,
pruned-parent fallback/outages, invalid results, busy/duplicate scans,
changed anchors, pending-spent outputs, budgets and no public route.
Real disposable Core lifecycle: three independent contract addresses
(one empty), two confirmed deposits to the first, one to the second,
one pending. Both indexes omit 15,000 sats; scan finds 42,000, 19,000,
0 confirmed even with primary raw provider down and simulated missing
pruned parents; 7,000 pending is later confirmed and reclaimed. Separate
approvals, transactions, explicit preflight, independently checked final
empty confirmed sets; 68,000 total test sats, reconciled recipient and
miner fees, no repeat 1,000-sat service fee. Existing regtest lifecycle
and browser/relay/security tests remain required.

## Production follow-up (requires separate approval)

Historical VPS inventory: 2 vCPU, 7.8 GiB RAM, 99 GiB available disk,
pruned synchronized node, no optional index. This is not a current load
measurement. Do not add electrs to this pruned node (electrs normally
requires unpruned historical blocks), install a second node, purchase
capacity, or maintain a persistent platform registry of fundraisers.
No mainnet `scantxoutset` on the shared live VPS is approved or has been
benchmarked. Confirm safe isolation, concurrency, rate limits, processing
budgets, privacy/terms, load/rollback safeguards and realistic mainnet
performance before any public integration. The existing, indexed Start9
could be evaluated through an expressly authorized read-only fixed
public fixture, with no changes or new service; do not assume its index
is available to or appropriate for production, expose it, or depend on
a personal node without explicit agreement. Prefer existing resources.
When safe independent confirmed enumeration is available, separately
validate provider completeness policy, pending/future coverage, and
large-fundraiser batching against the original requirement. Never mark a
provisional zero as an exhausted fundraiser.

Remain gated on physical phone claim, independent security review,
final release/operating policy, owner-approved merge and deployment.

## Public poster — owner clarification, final design gate

The cause takes precedence: campaign title, beneficiary photograph,
story and the two clear contribution/tracking QR codes. Use the official
bc1q21 logo and a small but legible attribution, e.g. “Fundraiser powered
by bc1q21” or “Smart Contract Giving powered by bc1q21”, with
`bc1q21.com` plainly visible (clickable where format supports links).
Prefer a modest footer or corner over the full wizard masthead if it
distracts from the appeal. A third website QR is optional only if it
does not confuse the two campaign QR actions. This is deliberately not
white label. This clarification affects the public poster, not the
existing wizard header. No redesign in this technical phase; present
final PDF/PNG layout, mobile legibility and scan QA for owner review
before launch. No hosting or retention of campaign story or photograph.
