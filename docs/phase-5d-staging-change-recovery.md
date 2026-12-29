# Phase 5d — isolated staging preparation and independent funding-change recovery

Owner authorized development and testing on 18 December 2026. Base
5f0d78ef6706e479fcda5c85e781e3cc76772c36, Phase 5c closed export/QR QA.
No merge, production deployment, new server, infrastructure billing, real
funds, production Core scan, credentials or modifications to Retail or
Professional authorized. Existing VPS is a pruned production node; no
evidence of a second synced dedicated staging node. Do not use the owner's
personal wallet node as staging by default.

## Impact and tests

- Shared native SegWit signer reuses the exact prior funding signing checks;
  initial setup review, outputs, 1,000-sat service fee and CLTV engine remain
  unchanged. New change review uses only the separate funding key, fixed
  native SegWit destination different from funding address, full verified
  prevouts, confirmed inputs, bounded 500-input batch, conservative fee
  bound and >=1,000-sat net output. Pending, uneconomic and later-batch
  outputs explicitly disclosed; no extra platform fee. Scope and exact
  review are bound to new snapshot before signing. Temporary funding funds
  are not locked; holders of the original words control both keys.
- Independent offline local recovery UI adds a separate recovery mode,
  reconstructs both public addresses, resets approvals and snapshots on
  mode changes, requires an exact trusted snapshot and explicit approval,
  exports signed data only and clears private session. No new dependency,
  network call, persistence or broadcast. Existing offline hash-only
  CSP and reviewed entry SRI remain enforced. Browser create receipt
  displays original change amount, not an assertion of current balance,
  reminds organizer to recover excess before handing over recovery words;
  private card includes exact temporary address/derivation path. No
  temporary address, amount or recovery key added to public campaign files.
- Automated unit tests cover wrong script/network/address, locked contract
  isolation, no service fee, wrong fee/review/snapshot, pending and tiny
  outputs, confirmed-only scope, multi-batch UTXO handling and safe staging
  gates. Real Core regtest lifecycle adds native SegWit change recovery
  before contract maturity using reconstructed backup; verifies net,
  Core mempool acceptance, zero remaining, unaltered 10k contract balance
  and one 1k fee. Offline browser exercises both recovery modes; existing
  complete lifecycle, 1,201-output, packaging, PDF/PNG/QR, privacy,
  connected/hybrid browser checks repeated. Mainnet actual payment is NOT
  part of Phase 5d development.

## Private staging: readiness and test plan, not provisioning

We need one dedicated, synchronized, pruned mainnet Core instance and
a separate machine/VM or explicitly approved isolated resources. Do not
change existing service configuration, disk pruning, ports or processes.
No production RPC credentials; localhost only, separate data directory,
cookie and process; no loaded wallets or imported keys. Verify available
storage, memory, I/O, network, synchronization, operator access and budget
before provisioning. No public scan endpoint or automatic scan/retry.
Require owner authorization for infrastructure cost and any mainnet money.

Once a genuinely separate node exists, an operator may create a marker
named bc1q21-fundraiser-staging.json in its real datadir, containing exactly
purpose=bc1q21-fundraiser-isolated-staging, network=mainnet, rpcPort=<explicit
nonstandard port>. This is JSON; use a numeric port. The marker is an
operator assertion, not proof of isolation. The private readiness CLI
requires an absolute resolved directory, exact marker, local cookie, explicit
loopback/nondefault RPC port, Core RPC logpath under that directory,
synchronized fresh mainnet/pruned chain, no loaded wallets and no active
UTXO scan. A node with wallet RPC unavailable fails closed; configure an
isolated node with wallet RPC available but no wallets loaded for this test.
Do not create the marker on an existing production/personal node.

Readiness (no scan; no wallet changes; no broadcast):
  node tools/staging-readiness.mjs --check-private-staging ABSOLUTE_STAGING_DATADIR NONSTANDARD_RPC_PORT

The operator exporter also enforces that readiness gate:
  node tools/operator-hybrid-snapshot.mjs --private-staging-confirmed-only-scan ABSOLUTE_STAGING_DATADIR NONSTANDARD_RPC_PORT PUBLIC_ADDRESS NEW_OUTPUT.json

Run only on a dedicated verified staged node with owner permission. Start
with a fixed public synthetic address (not a wallet; no payment) and then
a reviewed public historical address with available confirmed UTXOs for
pruned parent fallback. Do not log private data, customer values or probe
addresses in public CI. Check node health before/after; record elapsed
scan/reconciliation time, peak memory/disk/CPU and tip churn, output count,
fees/coverage, historical raw verification, omission/outage/reorg and
timeout behavior. Core's scan may continue after a CLI timeout: observe
scan status before any retry, never automatically abort. Require matching
tip and exact independently confirmed outpoint set; pending coverage remains
unknown. Assess whether 180s budget and external index bounds are adequate.
No public launch based solely on a successful read-only scan. Recheck
mainnet policy and actual resource usage on the staged node. No mainnet
signing, submission or money in this staging test.

References:
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/getblockchaininfo/
https://bitcoincore.org/en/doc/29.0.0/rpc/control/getrpcinfo/

## Owner-approved branding clarification

Fundraiser is branded Retail, NOT Professional white-label. Before public
launch use the official existing bc1q21 / Smart Contract Giving artwork
from the reviewed Retail repository on a recognizable header at the top of
the application and printable/shareable poster. Brand/wordmark on left,
Fundraiser on right, visible bc1q21.com and same identity on phone/desktop.
Printable PDF should include a safe fixed official website link, PNG should
remain readable and identifiable when shared outside the app. Maintain cause/
beneficiary as the primary campaign title; no endorsement implication, new
campaign hosting, donor tracking, external image fetching, unauthorized
third-party assets, or change to funding and tracking QR payloads. Reuse
the exact approved local brand assets (not an imitation), verify asset hashes
and responsive layout; actual graphic choice and mobile/export treatment
still require owner's design review. This is recorded for the next polish
pass, not implemented in this security-focused change.

## Remaining authorization and release gates

Real isolated mainnet scan/performance/provisioning is still outstanding.
Actual physical full iPhone and Android creation, release, offline recovery,
download/back/reload and real tracking still outstanding; owner previously
tested synthetic posters only. Independent human security review remains
required. Public scalable address index/completeness architecture and fee,
date, legal and privacy disclosures require final review. No real-money
pilot without explicit owner approval of amounts and staged workflow;
never merge or promote without distinct owner approval. No production route
or deployment workflow added.
