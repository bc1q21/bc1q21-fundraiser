# Phase 3c — authoritative discovery, large campaigns and independent recovery

Development-only branch; no merge or production approval. Base Phase 3b:
906f50e3ca332ad45c224e9c3e30ab777d58a24f. Specification v1.1;
retain approved browser-local non-custodial and no-campaign-hosting model.

## Implementation and impact assessment

- Added private Bitcoin Core discovery component with injected RPC
  transport, network/IBD/header/tip checks, exact validated P2SH/P2WPKH
  scripts, chainstate scan and mempool enumeration, and independent
  gettxout checks. Reconcile txid, index, script, value, confirmation
  count and coinbase status; reject incomplete/over-limit scans and
  changed tip or mempool sequence. A confirmed output spent in mempool
  is excluded only when chain-only state confirms the scanned output.
  Only public chain data are exchanged. No campaign database, wallet
  keys, secret storage, public API or unrestricted RPC passthrough.
- The confirmed raw-parent fallback addresses the existing pruned
  bc1q21 Core architecture. Try getrawtransaction with confirmed block
  hash, then an explicitly configured public-raw-only fallback.
  Check raw parent ID and actual UTXO against Core before the browser
  independently verifies it. The tested fallback simulates pruned
  history on the isolated non-pruned node; the real production node
  has not been queried or modified.
- Add direct coinbase handling: confirmed but immature coinbase output
  remains in the reported pending/deferred balance (reason
  immature-coinbase); after at least 100 confirmations it can be spent
  if the contract itself is mature. All ordinary deposits remain
  unchanged. No extra service fee on claims.
- Use the discovery component in the actual regtest harness; add
  separate preflight, simulated pruned fallback, direct coinbase maturity
  and 1,201 confirmed output stress lifecycle. Batches limited to 500
  inputs; re-query/review after each claim, guard against stale approval.
  1,201 outputs spread across 13 synthetic parent transactions;
  not 1,201 separately broadcast donor transactions.
- Standalone recovery HTML builder, no external dependencies, hash-only
  inline CSP with connect-src none, verified recovery JSON file import,
  review, refreshed snapshot, explicit confirmation, local signing,
  separate signed transaction download and best-effort in-memory cleanup.
  Public-only local Core snapshot and preflight helpers; neither
  broadcasts. No production campaign interface, fee address, server
  config or deployment workflow. See docs/independent-recovery.md.
- All changes isolated in Fundraiser repository; no modifications to
  Retail, Professional, Nginx, existing Core or production environment.
  The only workflow modifications are test-only read-permission CI.

## Deliberate limitations and launch blockers

A full UTXO-set scan and complete mempool enumeration can be expensive.
The private development adapter has bounded UTXO, mempool and response
limits and fails closed rather than presenting partial balances as
complete. Mainnet production design must decide trustworthy scalable
index/discovery, confirmation cross-checks, authenticated internal RPC,
rate limits, timeouts, concurrency and privacy/logging controls. No
public-facing full scan endpoint is authorized. The present component
and recovery helper can be used with an operator-controlled node;
busy mainnet mempools or missing raw parents may require a scalable
indexed source or a retry. An indexer's omitted outpoints cannot be
detected merely by validating the ones it returns. Do not claim total
completeness from such an indexer alone; use an authoritative scan or
explicitly disclose limits. The validated view is not atomic with later
broadcast; require refresh and preflight, handle rejection/reorg/retry.

The browser engine cannot establish consensus from a caller-supplied
JSON snapshot; users of offline recovery must trust the snapshot source,
refresh it and use Core preflight before any submission. No automatic
broadcast. Offline HTML UI is an independent recovery method, not the
full retail UI. Download usability, full production CSP/SRI,
network/persistence audit, failure/backup checks and phone/browser
tests are still required before launch. Immutable strings and browser
memory cannot be forensically erased. No mainnet funds used.

## Verified evidence before offline-tool integration

Commit 59870ea00c248ed956a87870c2b60d93e6cfbd52.
Both [pull-request run 50362631116](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50362631116)
and [push run 50362617792](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50362617792)
completed successfully. Verified logs: 27 synthetic unit/signature tests,
0 failures; browser smoke; actual Core initial fee/funding, premature
rejection, seven-input release, later release and narrow reorg status;
simulated pruned fallback and direct coinbase maturity; all 1,201
confirmed outputs from 13 parents claimed by Core-accepted, mined
500/500/201-input transactions, zero left.
12,010,000 synthetic sats gross, 384,620 miner sats, 11,625,380 recipient
sats, only the original 1,000-sat setup fee (not taken from the large
deposit total). Every batch independently re-reviewed and checked with
testmempoolaccept; old review rejected after each batch.

Additional local 29/29 tests after offline tool integration include
reproducible standalone output, CSP hash check, and offline bundle
reconstruction/signing in isolated JS. Real browser offline smoke
and actual UI flow tests must pass in CI before closing Phase 3c.
