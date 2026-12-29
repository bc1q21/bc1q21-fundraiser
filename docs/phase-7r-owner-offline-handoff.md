# Phase 7R — disposable owner offline signing and public handoff rehearsal

## Authority and 7Q evidence

The owner approved the formal closure of 7Q and development of 7R on 20 December
2026. The 7Q supervised observation returned the fixed public fixture at height
980996, 9 verified outputs totaling 318987 sats, incomplete coverage, 39.75 MiB
peak memory. The reader permission was revoked and unit unloaded; Core, Retail
and Professional postchecks passed. The owner opened the standalone readback
from the Windows Downloads directory and confirmed the same aggregate. This is
an owner-observed readback, not a complete balance or cryptographic VPS identity
proof. Owner authorization and evidence are recorded on draft PR #2.

## Scope

Development fixture only. No installed release-file changes, credentials, VPS
service activation, restart, network route, live reader/writer delivery authority,
real transaction or public campaign. No merge or production deployment. The
standalone HTML is a separate artifact, not the existing recovery page or public
Fundraiser frontend. Retail and Professional are unchanged.

The proof uses existing pinned cryptographic libraries and immutable fee
policy, synthetic mainnet-shaped output data, a fresh disposable 12-word
recovery backup, and the read-only candidate against an in-memory simulated
RPC/fetcher. The offline owner UI must never receive a real backup or funds.
The rehearsal marker is a scope guard, not authentication or a cryptographic
testnet boundary: mainnet encoding is deliberately retained for testing the
candidate. Do not distribute/disclose a real recovery file. Do not fund addresses
shown by this development artifact.

## Boundary and lifecycle

- Local file only; hash-pinned single-file build; CSP denies network access,
  forms and remote assets. No storage, transport, wallet RPC or broadcast.
  A fresh disposable recovery file must be downloaded and reimported; only
  the exact matching recovery is accepted. Release imports require the
  rehearsal marker. Funding and release modes are separate.
- Four typed public request operations (tip, funding-window,
  release-window, receipt); strict schemas, no arbitrary RPC, secret
  fields or writer operations. Requests correlate with random 128-bit IDs,
  exact operation, body, clock and one-use local session. Five-minute maximum
  age and explicit cancellation; no automatic retries. Public response
  verification does not independently authenticate its origin.
- Both indexes must agree; returned confirmed prevouts are locally decoded
  and validated by the existing engine. Coverage is still incomplete.
  A fresh matching review and two owner acknowledgements are required before
  signing; change in tip, outputs, fee or destination requires new review.
- Funding signs locally with the pinned 1000-sat setup fee and exact
  contract/change outputs. Receipt verifies the exact confirmed unspent
  output. Release uses the existing CLTV-maturity and fee policy with no
  repeated service fee. No submission occurs in the UI.
- Signed public packet carries exact hex, canonical txid, fee, scope tip and
  SHA256 of the ASCII transaction hex; this is an unsigned request for
  approval, not a root-issued approval credential. Never treat the claimed
  fee as actual node preflight evidence or the fixture marker as live proof.
  No live consume path or approval issuance is provided in 7R.
- Clear cancels local session references, clears displayed information and
  revokes object URLs. Private downloaded files remain on disk; browser
  memory reclamation is not guaranteed.

## Regression and release gates

Run node --test tests/owner-pilot-handoff.test.mjs to exercise synthetic lifecycle,
strict schemas, wrong correlation, replay, failed approval, changed snapshot,
backup marker, maturity, receipt, and packet digest. The fixture alone can
simulate submission. Run node tests/run-owner-pilot-rehearsal.mjs to exercise the
exact generated artifact in a disposable Chrome profile, including actual
backup download, reimport, gated signing, public packet download and cleanup.
CI also runs all existing regressions (including real systemd and regtest).

Build: node tools/build-owner-pilot-rehearsal.mjs NEW_FILE.html (non-overwriting).
Do not serve this HTML on any website. Do not paste private recovery into an SSH
terminal, chat or operator tool. The owner/operation handoff is not ready for
production use; subsequent phase must review the actual private operator transport,
authentication and approval boundaries before any real observation or submission.
