# Phase 5b — approved hybrid discovery, isolated development

Base: a6d92260c190d98b6de3871f4fa006785b1cd082 (Phase 5a).
Owner authorized development and automated testing of Mempool.space
enumeration plus independent Bitcoin Core output verification. The read-only
operator checks verified the deployed retail commit matches the reviewed
e0dc9a47bb8aa08f079d913edc699078c11ab22e and the live fee address matches the
pinned reference in server/retail-baseline.mjs. The existing node is pruned;
no suitable full address index is available. Do not publish operational
server capacity details or credentials. No capacity upgrade, external
infrastructure provisioning, production server change, mainnet broadcast,
production activation or merge is authorized by this phase.

## Impact assessment

Scope: separate Fundraiser server candidate and synthetic/regtest tests.
No changes to contract, cryptographic dependencies, fee economics, public
materials, browser workflow, Retail, Professional, hosting, DNS or deployment.
The fixed external API transport is server-to-server, accepts no user URL
or caller headers, issues GET only to https://mempool.space/api/ with four
specific operations (tip, address UTXOs, address stats and public raw
transaction hex), no credentials, redirect, persistence, telemetry or logging.
Core validates the address first. Only the public address or public
transaction identifier is sent; raw parent lookup is only a confirmed
transaction fallback when Core cannot supply it (e.g. older pruned blocks).
The provider can observe the server IP and correlate query addresses/timing;
public addresses are not anonymous. Explain this dependency before any
mainnet pilot. No new external browser connection: same-origin public
requests and local signing remain unchanged. Freshness, count, amount,
script, raw transaction ID, chain block, confirmations, coinbase and unspent
status are checked. The fixed request deadline, response and request count
limits and one in-flight discovery fail closed; no automatic retry, fallback
to zero, redirect following or arbitrary URL forwarding.

External mode intentionally does not enumerate Core's entire changing
mempool; external and local mempools are different and unrelated transactions
would otherwise make global sequence equality impractical. Two matching
per-address views and chain-tip anchors plus Core gettxout checks establish
only that the returned entries were validated at query time, not that an
external index is exhaustive or that a subsequent spend will be accepted.
Do not claim a real-time atomic snapshot. The adapter explicitly sets
complete=false and completenessSource=external-index-unverified even for
plausible, internally consistent lists. Existing engine/browser requires
complete=true; this candidate cannot be used to sign a mainnet release.

## Independent reconciliation and regression

Only a development/regtest process can explicitly enable the independent
Core chainstate + mempool scan. It compares the exact ordered outpoint,
amount, confirmations, script-verified status and coinbase, network and
chain anchor; disagreement refuses the entire snapshot. No public mainnet
full scan or automatic promotion. A test-only relay dependency injection
allows a connected desktop browser to use this reconciled path; non-test
relay mode rejects injection. The external HTTP interface is simulated
using a fixture ledger derived from recorded synthetic regtest transactions,
not the chainstate scan results. It asserts external destination and exact
public request parameters; no external traffic or actual user addresses
in tests. Test intentionally omits a contribution coherently from the
fixture and forces a provider refusal; independent Core rejects omission,
and provider outage blocks the view. Tests include pending/confirmed
donations, one setup fee, local signing, maturity and receipt, zero remaining,
raw fallback, incorrect origin inputs, deadlines, limits, stale/wrong chain,
spent outputs, duplicates, wrong amounts, 1,201 external candidates and
provider outage. The real regtest lifecycle and browser suite are repeated.

## Remaining owner gates

The actual external service API availability/content-type, policy/rate limits,
latency, mempool disagreement, pruned mainnet historical raw retrieval and
large campaign performance are NOT established by simulated API tests.
No production HTTP route exists; the actual external service is not invoked
by CI. Before a limited pilot, establish a private operator-controlled
independent completeness check away from unrestricted public scans; review
cost/resource limits and acceptable availability. A per-address external
index can coherently omit outputs, and ordinary Core gettxout does not
prove non-omission. Mainnet candidate remains unspendable until a reviewed
completeness policy is accepted and implemented. No rollout without owner
approval, physical device/export checks, recovery/fee/change review, security
and privacy review, staging and explicit final production approval.

References:
- https://mempool.space/docs/api/rest
- https://github.com/Blockstream/esplora/blob/master/API.md
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/
