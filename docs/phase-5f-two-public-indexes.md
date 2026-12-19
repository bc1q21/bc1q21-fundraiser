# Phase 5f — existing-infrastructure discovery candidate

Owner direction: prioritize the existing Mempool-based solution; avoid a
new computer, new node, or paid server. Owner has an operating Start9 full
node available only as a possible fallback, not permission to connect to,
change, expose, or load work onto that personal node. Existing production
VPS remains untouched. This phase is development and automated testing
only, not approval of a public route, risk acceptance, real-money trial,
merge, deployment or infrastructure changes.

## What we can do without another node

Mempool.space enumerates candidate UTXOs and address statistics. A second
fixed endpoint, Blockstream.info (Esplora), corroborates the public data.
The existing pruned Core RPC can verify known outpoints, amounts, scripts,
confirmations, block anchors and raw transaction IDs; it does not need
a full historical address index for those checks. A potential historical
raw parent is obtained from Mempool only if Core cannot supply it, then
decoded and checked against Core's current output. No full-set or whole
mempool scan is called by this candidate. Neither a new node nor a hosting
subscription is necessary for developing and simulating this arrangement.

The two providers must agree on their tip, canonical outpoint identifiers,
values, confirmed status, confirmed block hashes/heights and address
statistics; check again after Core verification. Each has response/time
limits, an overall request/UTXO/raw-byte budget, restricted GET routes,
no redirect/credentials/caller-supplied URLs, and a single in-flight
discovery. No retries or downgrade to one-source spending. Reject outages,
rate limits, stale/mismatching tips, disagreement, malformed or changed
views, duplicates and Core conflicts. Responses can arrive in a different
order and include irrelevant extra metadata. Both services can see public
address queries and the server IP; do not send names, stories, photos,
recovery phrases, private keys or user IP headers. No additional public
browser connection, persistent campaign data, dependency, fee, contract,
signing or UI change. Production use of upstream public address APIs and
potential rate limits must be reviewed before activation.

## Important remaining limit

Two public indexes agreeing is corroboration, not independent proof of
completeness: both could omit the same UTXO or face correlated failures.
They can also see different pending spends, so this conservative candidate
may defer a legitimate release until they agree. A missing UTXO is not
destroyed; it remains at the time-locked contract and can be claimed in a
later release. That is not sufficient reason to silently describe a
partial release as complete. The candidate always returns complete=false,
never confirmedComplete=true, even for zero reported balance. Preserve the
existing external-index-unverified source classification, plus corroboration
metadata; test that mislabelling complete=true still cannot authorize signing. Existing
signing/receipt gates remain unchanged and this new module isn't routed
to the public or development relay. User-facing trust/coverage decisions,
including single-index outage fallback, require separate discussion and
review; no mainnet signing policy is relaxed by this change.

## Staging without new infrastructure

Keep real Core transaction lifecycle/regtest (including independent
chainstate discovery) as the control, and add two independent endpoint
fixtures from the recorded synthetic ledger. Compare 65,000 sats, pending
outputs, missing contribution from either endpoint, common omissions,
secondary outage, and post-release zero results. Public endpoint probes
on disposable CI use only a deterministic non-wallet synthetic script
hash and the genesis transaction; no funds or customer data. A passing
probe demonstrates live API/schema compatibility only, not uptime,
large campaign scale or completeness. Actual mainnet use is not tested
by fixtures.

If independent confirmed-UTXO mainnet verification is still needed, first
assess a read-only local query against existing owner-approved indexed
infrastructure (e.g. Start9's Electrs if installed and ready). Do not
expose administrative RPC or Electrs, install anything, touch personal
wallet information, send private material, or change configuration.
Do not run unbounded scans on production or personal nodes. A private
operator Core chainstate scan can independently enumerate current
confirmed outputs even when pruned, but it can be resource-intensive and
requires explicit permission, capacity review, safe isolation and an
approved protocol; never a public API operation. The earlier isolated
staging guard remains in force. If no safe independent test is possible,
report this remaining limitation rather than provisioning hardware or
weakening security controls. No new spending authorization or deployment.

References:
- https://mempool.space/docs/api/rest
- https://github.com/Blockstream/esplora/blob/master/API.md
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/

Still outstanding: actual production-capacity and independent mainnet
coverage validation, acceptance/review of any proposed release policy,
physical end-to-end smartphone testing, external human security review,
owner-approved pilot and final deployment.
