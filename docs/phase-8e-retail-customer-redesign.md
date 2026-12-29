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

## Consolidated owner-preview refinement
- Retail Pico v1.5.13 and style.css inspected read-only at the above pin;
  use the Retail button sizing, colors, responsive type sizing, circle
  stepper, recovery callout, confirmation dialog and deposit panel conventions.
  Fundraiser-specific content and existing program safeguards are retained.
- Details labels explain optional credibility references directly; initial
  contribution is at least 10,000 sats, separate from setup and mining fees.
- Up to two optional JPEG/PNG photos, 8 MB each; recommend 1600 × 1200
  landscape or 1200 × 1600 portrait. Other dimensions fit without distortion.
  Locally decoded pixels only; a single centered fitted frame or two
  balanced slots. No photo means no image area. Letter page remains the
  fixed output; reject overflow before funding. Marketing text right aligned
  to the same inset as the logo on the left. Logo dimensions remain native.
- Back before payment retains public form draft and sanitized image pixels
  only in the current session. Returning from recovery to details discards
  the abandoned unfunded contract and words; continuing creates new ones.
  Returning from the funding page before any attempt shows the same words.
  The recovery acknowledgement modal gates Continue. Once payment starts,
  Back and repeated payment are disabled; only the exact verified receipt
  enables Continue to the poster. No persistent secret download or storage.
- Automated checks exercise both dialog decisions, draft and photo retention,
  newly generated words after editing, mobile layout at 390px, desktop
  funding layout, repeat-payment prevention, receipt gating, two-photo
  export, alignment, Letter PDF, recovery and release, and cleanup. Physical
  phone/print and actual private mainnet integration remain separate gates.

## Beneficiary handoff and final owner corrections
- First-stage Back and final Finish clear the in-memory session before opening
  the bc1q21 homepage. Back before funding asks for confirmation when edits
  exist; after an attempted payment the prior restrictions remain.
- Creation introduction is shown only on stage one. The fixture-only warning
  remains visible throughout. Poster QR labels sit nearer the codes with
  balanced spacing below them; the same one-page Letter output is preserved.
- After the exact initial funding receipt is verified, the organizer receives
  a separate downloadable one-page beneficiary claim card, with the actual
  link and QR. The link has only the public contract address and UTC date in
  a strict same-origin loopback fragment. The card contains no recovery words.
  The organizer provides the words securely and separately; no secret exports.
  The poster remains public and contains no beneficiary claim link.
- Opening or pasting the claim link populates public contract context locally
  and asks only for the 12 secret recovery words. Manual date and address
  entry remains an explicit fallback if the link is lost. Word and contract
  reconstruction remains local; a verified node response determines maturity,
  and no receiving or signing workflow is shown while locked. The actual
  destination, verified input amounts and mining fee are approved before
  local signing and explicit submission. No completeness guarantee is made.
- The owner-only preview link works only on the laptop with the loopback
  preview running. The separate synthetic maturity action advances the
  simulated chain and adds two test deposits; it cannot interact with a
  real node. A durable public claim URL, physical phone scan and mainnet
  integration are still separate acceptance gates. No live Bitcoin.

## Owner-approved five-step refinement
- Hide creation/release workflow tabs throughout the isolated customer
  preview; the beneficiary enters by the claim link. Legacy diagnostics
  keep their original navigation. No Retail, Professional or live route
  changes.
- Step four is the public poster only; step five is the separate beneficiary
  claim card, with the same link and QR. Back and Continue use the Retail
  controls. Back from the poster returns to the confirmed, read-only payment
  screen; cannot re-open signing, expose recovery words or permit another
  payment. Back from the claim card preserves both exports and the link.
- Finish opens a Retail-style modal rather than an inline checkbox. The
  organizer confirms they saved/shared the poster, retained the claim card
  or link and safely wrote down the 12 words to give the beneficiary
  separately. No closes the modal and preserves the session. Yes is gated
  on the prior initiated exports; only then clear the session and return
  to the homepage. Browser export events are not proof of disk storage;
  the explicit acknowledgement remains required.

## Beneficiary welcome and Retail-derived receiving wallet
- The claimant sees a welcoming heading, the release date, plain-language
  wallet setup guidance using the same 12 words, BlueWallet's official
  website and instructions, and a clear simulation-only warning. No actual
  wallet setup or real recovery words are needed in the synthetic preview.
- The preview derives the receiving address locally using Retail's second
  BIP84 external address (m/84'/0'/0'/0/1) after the recovery words and
  original contract match. It does not accept a manually entered destination.
  The general engine and other diagnostic/owner release paths retain their
  existing destination capabilities. Neither the funding path nor CLTV
  contract/signing path changes.
- Verified maturity and confirmed outputs lead directly to the existing
  exact amount/fee/destination review. Explicit approvals, refreshed
  snapshot, review binding, local signing and separate preflight/submission
  remain. The expected receiving address is re-derived before signing.
  Invalid words fail locally and prompt for spelling, order and spacing.
- Tests compare to an independent Node/OpenSSL key derivation and to the
  original Retail path in the browser, verify the actual simulated receiving
  output's script/amount and check that changing a hidden destination input
  cannot redirect funds. Actual BlueWallet device setup and live private
  integration are deferred acceptance gates.

## Simplified beneficiary claim (fixture only)
- Retail's visible multiline word entry, with spelling assistance, automatic
  capitalization and autocomplete disabled; retain incorrect words for easy
  correction. Clear words on successful local signing, session exit and
  pagehide. Never persist or send the words.
- Automatically verify twelve entered words locally and look up the public
  contract only after a match. Locked/no-eligible-output messages remain
  inline. The separate simulation clock action (not a live customer action)
  does not release funds. Display the exact verified destination, amount and
  mining fee immediately above Continue, with an incomplete-coverage notice.
- One Continue on the visible eligible quote is explicit approval of that
  quote and submission. Re-derive the destination, obtain a fresh scoped
  snapshot, compare the exact reviewed terms, sign locally, preflight the
  signed bytes, and submit only once. No automatic retry, no approval from
  typing or verifying words, no intermediate review/signing pages.
- Acknowledged submission presents pending status, amount, warm closing and
  a single Finish which clears the session and returns home. An isolated
  synthetic status endpoint only reports a previously submitted one-output
  P2WPKH fixture transaction; check its exact expected script and amount.
  Unknown or uncertain state never implies confirmation or permits automatic
  resubmission. Public mempool links are intentionally absent for fictitious
  transactions. Real status/explorer integration and device/wallet tests
  remain separate live acceptance gates. Creation and all other tools remain
  unchanged.

## Final owner wording and exit polish (fixture only)
- A verified locked gift has a reassuring inline message referring to the
  release date already displayed. The duplicate status and Check again
  control are hidden while locked; the synthetic maturity control is
  retained only in the fixture. If wall-clock date has arrived but the
  consensus lock is still active, explain that network eligibility is
  pending. Never imply that unverified deposits were found.
- The eligible quote uses four rows: receiving wallet address, fundraiser
  amount available, mining fee and wallet receipt. Omit the zero setup fee
  at release; no fee or transaction logic changes. Keep the incomplete
  coverage qualification in the explicit Continue notice.
- Accepted submission uses the existing simulation marker and plain
  BlueWallet/compatible wallet pending-confirmation guidance, without
  implying that confirmation timing is guaranteed. Explain why a donation
  QR may still receive late contributions and how to use the original
  claim link and words again. Status check remains synthetic; a real
  transaction link is a separate live qualification.
- Finish clears all existing in-memory and DOM session data before direct
  homepage navigation, hiding both application panels during navigation,
  including pagehide. BFCache restoration resets to a clean creation
  screen. No intermediate page is rendered by the app. The browser test
  observes hidden panels at navigation and during simulated pagehide.
  Physical browser navigation timing is still owner acceptance.
