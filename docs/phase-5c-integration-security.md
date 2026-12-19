# Phase 5c — controlled integration and security review
Base ba1d95a26cb551b168c05dd009fcde820e7cdd3b, owner-approved Phase 5c development/test.
No production configuration, merge, VPS changes, real deposits, broadcast,
new hosting or mainnet deployment. Retail/Professional untouched.

## Verified design: private confirmed completeness

A pruned node retains its confirmed UTXO set but is not an address history
index. The private operator reconciler uses a single explicit Core
scantxoutset on the validated address script, verifies the scan tip/count/
total/script/value/height, obtains a fresh external index view at the
same chain anchor, compares the entire confirmed outpoint set, and checks
current gettxout for each candidate. If an output is omitted by the index,
spent in the local mempool, duplicated, stale, on a different tip, or has
a value/status discrepancy, refuse the entire snapshot. Requests are
bounded and no automatic retries. A confirmed output potentially consumed
by a pending spend blocks a release until it can be reconciled. This does
not enumerate a global mainnet mempool; independent unconfirmed coverage
is explicitly unknown. A new donation or reorg can occur after the check;
fresh independent review then exact signed txid/fee preflight remain required.

The report is marked complete=false, confirmedComplete=true,
coverage=confirmed-only, pendingCoverage=not-checked, exact public address,
network, chain tip, and only confirmed rows. It is not silently relabeled as
a complete all-deposit snapshot. The standalone offline signer explicitly
opts into confirmed-only review and signing, checks the marker/address/
status, binds scope to the approval, and displays a prominent unknown
pending-balance disclosure; changing scope or inputs requires reapproval.
Normal connected receipt/funding/release snapshot gates still require a
full snapshot. Standalone import necessarily trusts the operator's snapshot:
metadata is not a cryptographic proof of chain completeness. No private data
is accepted by the staging snapshot exporter or Mempool API.

The operator CLI is NOT wired to an HTTP route, public or otherwise. It
requires an explicit isolated staging datadir and nonstandard loopback
RPC port, no wallet/broadcast methods, exact public address, new output file,
and explicit confirmed-only scan flag. Do not run against existing production
Core. Mainnet scan performance/tip churn, memory/disk load, upstream rate
limits and user availability still require isolated staging evaluation.
If a client-side scan timeout occurs, observe staging node scan status before
retrying (Core may continue the scan). The controlled manual path is not
yet the intended public one-click UI. Deployment approval is separate.

## Public API probe; no customer data

Four real read-only HTTPS requests using one fixed synthetic script-hash
address derived from a public label (not a wallet) and the historical genesis
raw transaction. No customer IP forwarded, production credentials, user
addresses, signed hex, private words, campaign photo/text or funds. Tests
tip, stats, UTXO schema and balance, actual genesis txid double SHA256,
MIME and bounded latency. CI push only; distinct nonrequired compatibility
step so an external outage cannot invalidate deterministic regtest tests.
Inspect actual logs, never infer real API success from overall CI status.
No actual mainnet node scan or transaction in CI. The provider sees the
runner/server IP and addresses queried; publication/tracking link itself is
external, so users must understand public blockchain data and query privacy.

## Security and privacy review (development)

Re-reviewed source, previous approved spec, pinned libraries, browser
transport and cleanup, public/secret separation, image sanitization, link
escaping, fixed relay routes and fee/preflight controls. Added SHA-384 SRI
on entry module, local QR script and CSS; test verifies exact file hashes.
Transitive ES modules are not covered by entry SRI, so the full reviewed
module graph and deployed hashes/protected deployment still require a
deployment integrity check. Offline single file CSP hashes entire script
and CSS and denies connections. Same-origin connected regtest CSP,
no-store, fixed schemas, no generic RPC, no third-party scripts or persistent
campaign/secret state. Static source guard plus actual browser network trace.
No complete guarantee of forensic deletion; browser extensions/OS,
intentional private downloads, screenshots and public blockchain data persist.
A malicious origin server could replace both HTML and integrity attributes:
owner release gate and source/deployment validation remain critical.

No new cryptographic dependency. Pinned test-only artifact uploader stores
only three synthetic public poster outputs; no browser profile or private
recovery or signed files. No mainnet payment address on poster, and tracking
QR intentionally points to example.invalid. Physical iPhone/Android
compatibility does require actual devices; automated 390px layout is not
a substitute. Independent actual browser PDF parsing/rasterization attempted
on disposable CI runner; if missing, record skip and validate downloaded
synthetic artifact separately. Test fixture is deliberately marked REGTEST.

### Outstanding launch blockers
- Real public API probe result and ongoing upstream reliability/privacy
  disclosure; real pruned-mainnet isolated staging completeness performance,
  historical parent fallback and failure/retry behavior not demonstrated
  by simulated mainnet RPC. Production route remains disabled.
- The operator reconciler is manual, not a scalable public scan endpoint.
  No automatic mainnet scan on current VPS. Need a reviewed controlled
  pilot workflow and public-launch architecture/limits; user explicitly
  approved Phase 5c but no real-money pilot or deployment.
- Separate independent human security assessment (this is internal
  engineering review, not a completed third-party audit).
- Physical phone wallet/QR/PDF/download/back/reload tests, explicit user
  acknowledgment; verify actual export link interactions.
- Initial temporary funding-key change recovery UX (private package records
  derivation path; recovery of excess funds needs user-friendly tested flow),
  date ceiling and fee/target/disclosure/terms review. Keep 2038 ceiling;
  no changes to approved fee economics or contract construction.
- Owner approves limited-value mainnet pilot and final production deployment
  separately. No merge/production change in this phase.

References: https://mempool.space/docs/api/rest ;
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/ ;
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/ .

## Owner's physical export QA — 18 December 2026

The owner opened the two PDF and two PNG copies supplied for the synthetic
regtest poster and confirmed they opened and looked good. Physical iPhone
scanning of the contribution QR handed off to Blink; no payment was attempted
or verified. The tracking QR opened the deliberately non-resolving
example.invalid regtest URL (expected; the physical scan/link recognition
passed). The owner noted that the Track deposits caption was off-center.
Center both captions in their own QR rectangles in the shared canvas
renderer, with a scoped canvas alignment save/restore and a regression
asserting centering against the exact link rectangles. Both export formats
use this renderer. No destination, QR payload, contract, fee, security
policy, or production changes. This validates physical poster viewing and
QR recognition on the tested iPhone, not the full mobile creation/release
workflow, Android devices, mainnet wallet payment, or a live tracking click.
The real mainnet tracking URL is generated from the exact contract address;
the publicly hosted tracking service still requires actual mainnet pilot
validation. Mainnet staging/performance, separate independent review,
temporary funding change recovery, public launch architecture and owner
approval remain outstanding.
