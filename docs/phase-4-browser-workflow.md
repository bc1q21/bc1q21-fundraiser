# Phase 4 — browser workflow (isolated development)

Base 678778017a5d79e2a035599c7f9b6aab08c12f93. Specification v1.1.
No live website, production fee destination, broadcaster, campaign database
or production deployment configuration is included. Test-only interface
hardcodes regtest and rejects mainnet recovery packages.

## Open locally
From a verified checkout, run `sha256sum --check vendor/SHA256SUMS` and
`node tools/serve-development.mjs`. Open http://127.0.0.1:8765/web/index.html
on the same machine (local-only static server, no uploads, no logging).
Do not use production recovery words or funds. The test-only fixed setup fee
address is a public synthetic fixture (NOT the approved retail fee address).

1. Enter campaign title, beneficiary, story, one optional JPEG/PNG, UTC
   future release date, optional target, optional beneficiary link and up to
   two organizer-supplied reference links. HTTPS only; no automatic requests
   to supplied links. Photo signature/size/dimensions checked; rendering
   decodes pixels, strips original embedded metadata and drops the original.
2. Generate an isolated 12-word contract and private package locally.
   Save the recovery JSON and optional private text card. Re-import and
   compare the exact package before initial funding. A preview is rendered
   locally before funding to catch layout errors; not yet available to share.
3. Fund temporary regtest address using a separate test wallet. Use
   `tools/core-snapshot.mjs` to make a public snapshot, review the exact
   contribution, fee, change and outpoints; refresh the snapshot before
   signing. Save signed funding JSON, manually preflight and broadcast on
   your own regtest node. Confirm the contract output and exact signed
   transaction (including 1,000-sat setup output) from a new trusted snapshot.
4. Review public poster; export its PNG or raster PDF with clickable URI
   annotations, or copy/save public text. QR funding payload is amount-free
   bitcoin: URI; tracking URL template is mempool.space for mainnet, but
   regtest uses example.invalid (demo only; not a functioning public explorer).
   All test exports explicitly warn against real donations. No private
   recovery fields enter the public material object.
5. Confirm exports saved and clear. Release tab imports private JSON,
   verifies the contract, checks public snapshot maturity/amount/scripts,
   reviews fees and destination, refreshes, signs one batch locally, and
   exports signed JSON for separate Core preflight/broadcast. Reload backup
   and refresh for later inputs/batches. No additional release service fee.

## Impact and verification boundaries
- Only Fundraiser development branch; no changes to Retail, Professional,
  navigation, production DNS/Nginx/server or owner approval gates.
- New local QR dependency is byte-identical pinned Retail QRCode.js,
  MIT notice retained. Verify integrity before startup. No external scripts,
  network requests from application JS, remote font, campaign upload,
  database, analytics or auto-clipboard. Development server sends no-store,
  strict CSP meta (connect-src none), no-referrer; production headers, SRI
  and supply-chain/integrity review still required.
- Static test fixture snapshots simulate trusted node responses in browser.
  Core lifecycle suite separately exercises real regtest. No claim that
  an arbitrary imported JSON snapshot proves live chain state. Production
  discovery/preflight/broadcast integration and approved fee address are
  Phase 5 prerequisites, not part of this local UI.
- Local generation uses provisional wall-clock time until funding review
  verifies node median time. Public export gate checks confirmed initial
  output and exact signed funding transaction as supplied by trusted node.
  All funds remain independently recoverable if publication fails.
- Link and text validation, QR integer module/quiet-zone rendering, canvas
  pixels, PDF link annotation escaping, download gating, best-effort session
  cleanup, private/public separation and stale approval gating implemented.
  Real mobile Safari/Android wallets, physical QR scanning and PDF-reader
  interoperability, actual filesystem save/reopen tests, reorg/retry and
  full privacy/security assessment remain launch gates. Browser file
  retention/OS/extension history and forensic erasure cannot be guaranteed.
- The local prototype uses manual snapshot imports and signed transaction
  downloads rather than production network calls. It deliberately does not
  publish a campaign, broadcast or activate any contract. User-controlled
  download/backup acknowledgements cannot prove OS-level persistence.
