# Phase 8E — Retail-derived customer redesign
Scope: isolated Fundraiser development and synthetic preview only. No production
changes, public route, live RPC or transaction, or modifications to Retail or
Professional. No actual owner information, credentials, seed phrases, or pilot
receipts enter this public repository.

## Reference (reviewed read-only)
Retail source at d39c5760186000b870616e00f014ec15c19b1c33:
- Frontend/index.html: payment totals (finish_schedule), recovery-word screen
  and acknowledgement, deposit QR and payment detection, ready/error states.
- Frontend/bc1q21-h08.js: fee estimation, local key generation, one-shot deposit
  pipeline and local signing. Frontend/UIRenderer.js and CryptoManager.js:
  local display and key derivation.
- Frontend/gift/index.html and gift-h08.js: recipient recovery and claim experience.

Use the existing customer model rather than exposing operator controls.
Fundraiser's distinct contract, explicit fee/recipient constraints and
confirmed-only verification remain unchanged. Never treat estimated fees or
incomplete address coverage as a guarantee.

## Customer preview implementation
- Details: plain heading, optional reference explanation, HTTPS or X handle,
  grouped first contribution (minimum 10,000 sats).
- Paper recovery: show 12 locally generated words in order, exact public
  date/address, explicit handwritten acknowledgement. No recovery files,
  private card downloads, uploads, persistent application storage. Clear
  visible words on continue; clear session memory/DOM and object URLs on
  finish, pagehide and restored page. Browser/application cleanup does not
  guarantee forensic memory erasure. Keep words, release date and public
  address. Old isolated regtest diagnostic/offline tools stay separate.
- Payment: one contribution/fee/total summary and nonpayable synthetic QR.
  One explicit simulation click creates exactly the synthetic deposit amount
  via isolated fixture route; fresh two-index/verified output review, exact
  one-input quote match, independent revalidation, local signature,
  exact preflight, one submission attempt, exact confirmed receipt.
  Fail closed on changed terms or uncertainty; permit receipt checks only
  after acknowledged submission. Fixed 2 sat/vB is a **simulation estimate**,
  not current network pricing; no real payment address or wallet URI shown.
  It is not a public payment implementation. Real fee estimation, waiting
  for actual deposits, multiple-input/partial payments, exception handling
  and separately approved private mainnet integration remain release gates.
- Poster: Letter aspect 1240×1605, one 612×792-point PDF page; full-width
  neutral photo frame with contained image, absent when no photo. Two
  equal QR areas, no printed tracking URL, preserve public funding address,
  optional references and disclosure, stronger marketing footer.
  Measure layout before funding; refuse unfit content rather than clipping.
  Public PNG/PDF only, native share for supported file-sharing browsers
  (cached PNG before the gesture); fallback downloads. Phone testing and
  physical print verification still needed.
- Release: paper recovery verifies original date/address, retains verified
  batch review, destination and maturity checks, local signing,
  preflight/explicit submission, no signed release download in customer
  preview. Not a production claim route.

The existing contract engine, core reader/writer, repository release
artifacts and server permission model are not redesigned. Browser fixture
changes are isolated to the explicit mainnet-shaped rehearsal.
