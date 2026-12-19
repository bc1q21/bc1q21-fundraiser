# Phase 5a — connected integration and production architecture groundwork

Development only. Base Phase 4: 0b63a120a2c4b9bc1dce8f3c4961d76eef21924a.
No merge, deployment, production credentials, VPS/Nginx edits, Retail or
Professional modifications, or use of real funds.

## Retail baseline and production decision

Retail current main inspected read-only: e0dc9a47bb8aa08f079d913edc699078c11ab22e.
Frontend/service-fee-address.js blob 224d32f8dca1bafe61e03d0959db7bd83347c9fb
sets bc1qvqajk78h2tqvajyzy8ffgd3p7a693gem9gvk2x; the engine independently
checks its canonical native SegWit format. SchedulePlanner.js calculates
1,000 sats for one date. The public test funding transaction from the
founding experiment also used that fee address. Store as a reviewed reference
only, not an active mainnet setting. Confirm against actual authorized release
artifact and owner before enabling a pilot. Retail now has a 2105-12-31
ceiling; Fundraiser retains its independently tested conservative 2038-01-18
ceiling. Extending this is separate scope requiring script-boundary tests.

Current documented VPS design uses pruned Core, existing protected
Retail/Professional services and path routing. Never expose unrestricted
scantxoutset or RPC relay to internet. A private controlled full scan is
useful as an independent recovery/completeness check. It is not a scalable
per-public-request discovery service.

Candidate indexed adapter server/indexed-discovery.mjs uses an explicitly
operator-approved local Esplora-compatible address index. It requests
per-address UTXOs and chain/mempool stats, checks count and sum balance,
requires indexed tip to equal Core tip, decodes and verifies each parent,
checks outpoint amount/script/confirmations/coinbase with Core (including
confirmed block hash), rechecks index and Core anchors, refuses disagreement
and bounds. Mainnet mempool sequence stability is deliberately conservative;
busy-chain retries and performance must be assessed. Index completeness
remains a trust assumption: a consistently dishonest/lagging index can omit
UTXOs without Core gettxout detecting omitted rows. Test illustrates this
limitation explicitly. Candidate adapter is NOT exposed in connected UI
or a production endpoint and has not been tested against an actual Esplora
instance. Prefer operator-controlled index with independent reconciliation and
full-scan fallback in a bounded operator process; actual index infrastructure,
storage requirements/ownership, performance and availability must be decided
before launch. A pruned node alone is not a historical address index.
No third-party public provider is silently configured. If considering one,
review omission, privacy disclosure, rate limits and availability first.

References consulted: Bitcoin Core 29 RPC testmempoolaccept and
sendrawtransaction docs, Esplora API address stats/UTXO docs.
https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/sendrawtransaction/
https://github.com/Blockstream/esplora/blob/master/API.md

## Connected workflow

New explicit local-only service tools/serve-connected-regtest.mjs expects
REGTEST_RPC_PORT and REGTEST_COOKIE_FILE for a dedicated isolated node.
It verifies the cookie and refuses a non-regtest chain. The server binds
127.0.0.1, has fixed static routes and four public POST methods: tip, snapshot,
preflight and broadcast. Exact request fields, bounded bodies/responses,
fixed loopback origin/host, no CORS, no generic RPC, no wallet RPC, no
request logs, no campaign data, no persistence, rate/concurrency cap,
no-store headers and CSP. Only signed bytes, expected txid and fee travel
for preflight/broadcast; broadcast additionally requires explicit approval
and repeats Core preflight; conservative maximum fee rate and zero burn
allowance. No auto-retry of uncertain submission. Browser verifies response
ID and fee and retains signed export/independent recovery. Session cleanup
aborts ongoing requests when possible; once an explicit broadcast reaches
Core it cannot be undone by browser cancellation. The original offline
manual recovery path remains separate.

Only in connected regtest mode, node tip and address discovery replace
manual public snapshots. Browser still creates and signs locally, verifies
saved private backup, reviews refreshed inputs, requests node preflight,
and requires separate button click to submit. It checks confirmed exact
initial contribution plus fee before sharing. Release uses full address
snapshot, rejects early signing and has no additional service fee.
Actual isolated Core regression orchestrates donor/recipient wallets,
initial funding, confirmed receipt gate, two later deposits, early rejection,
mature claim of three outputs totaling 65,000 sats, receipt and zero remainder,
one setup fee. Separate 1,201-output lifecycle repeated. No actual mainnet.

Zero-output hardening: consensus-valid zero-value UTXOs must not poison
discovery. Exact value zero is recognized and disclosed as uneconomic on
release; funding review excludes confirmed zero value from selected inputs
and records it as zeroValue. Negative/fractional amounts remain invalid.

## Privacy / export evidence and remaining gates

Independent test-only, pinned jsQR decoder validates actual PNG and
PDF-embedded JPEG QR payloads, including exact amount-free bitcoin URI and
regtest-only tracking URI. The app does not load jsQR. Actual desktop Chrome
test download files are checked in an isolated temporary profile. No
production campaign data or real secrets. Browser DevTools observes requests
without logging payloads; same-origin exact public API schemas only.
These automated tests do not substitute for independent PDF reader,
physical iOS/Android wallet scanning, real mobile download/back/reload
and privacy checks, full CSP/SRI dependency and server log audit, or
independent security review. Production integration, index choice,
staging and owner-approved mainnet pilot remain unapproved/outstanding.
Owner alone approves any production deployment. Do not create a live
deployment workflow or enable production from this branch.

Paper recovery and funding UX follow-up: the regtest release interface and
standalone local recovery tool now accept original 12 words plus UTC date and
network (regtest fixed in connected app), require an exact match against the
recorded public contract address, clear word fields immediately, and preserve
JSON import. Actual connected browser regression uses this paper path. Temporary
initial funding QR independently decoded. Change to the temporary funding
address is explicitly disclosed and private card records its derivation path;
production user-friendly excess funding/change recovery remains a launch gate.
Independent Poppler PDF parsing/rasterization tested if available on CI;
physical phone wallet/reader compatibility still requires owner/device checks.
