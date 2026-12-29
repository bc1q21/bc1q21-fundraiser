# Phase 7C — isolated mainnet-shaped browser and submission rehearsal

Owner approved development of Phase 7C and a wider Fundraiser heading, not
production activation, deployment, real funds, a live VPS change or merge.
The Fundraiser asset uses bold oblique lettering (DejaVu Sans Bold Oblique,
sampled blue, 292×26 px, placed x10/y11). It fills the original heading
rectangle. Original asset, shield, wordmark, website QR and Powered by
pixels outside x0–310/y0–43 remain identical (zero differing pixels).
The derived logo is hash-pinned. Retail and Professional are unchanged.

## Rehearsal only

- Existing browser workflow can enter mainnet-shaped **fixture-only** mode
  only when served with the explicit marker by a loopback HTTP relay. It
  uses the Phase 7B mainnet contract, pin, scoped funding/release signing,
  receipt and backup checks. Same-origin requests carry exact public
  operation schemas and signed bytes, never recovery words or campaign
  details. Mainnet simulation responses must carry a rehearsal marker.
  Fixture-only backups are marked; paper import remains disabled in
  this simulation. Synthetic poster has a warning, deliberately invalid
  (non-payment) QR payloads and no actual mainnet address. Funding QR
  is suppressed. Normal regtest and offline paths remain unchanged.
- Separate bounded submission coordinator shares an active slot with
  read-only operations. Explicit test-only injected RPC and index functions,
  owner gate, stop, deadlines, quotas and validated chainstate/tip.
  First preflight checks exact txid, exact fee, decoded vsize, fixed fee
  cap (0.01 BTC/kvB, i.e. 1,000 sat/vB) and acceptance. One volatile
  90-second approval digest binds exact bytes, txid, fee and tip.
  Broadcast requires fresh matching approval, consumes it and repeats
  acceptance and readiness before simulated submission with zero burn
  allowance. No raw bytes stored by coordinator after requests. An
  uncertain send locks subsequent writes until operator/reset review;
  read-only receipt checks remain available. Browser disables repeat
  submission in that session following an attempted send. A successful
  submission is not confirmation. Exact initial outpoint must be confirmed
  before public material export.
- Separate fixture-only loopback relay has no production launch entrypoint.
  Exact routes, strict same-origin/host and JSON schemas, body/response
  limits, no arbitrary RPC, no production reverse-proxy route. The
  injected fixture is an in-memory synthetic ledger and synthetic two-index
  responses; it cannot contact Core, public explorers or Bitcoin peers.
  Entirely simulated policy responses are not proof of mainnet consensus.
  Existing real regtest and nginx lifecycle tests are the complementary
  consensus/service rehearsal.

## Remaining gates
This is not deployable mainnet service: actual production credential
for submission (read-only adapter unchanged), reviewed restart and
whitelist reconciliation, actual mainnet service activation wiring,
resource/rate measurements on existing VPS, independent security
review, physical iPhone and desktop lifecycle, an explicitly approved
small mainnet pilot, and owner-controlled final merge & deployment.
No production deployment, capacity purchase, live transaction or existing
service change performed. Future production design must decide how
bounded preflight state handles concurrent public clients, without
persisting campaign/secret data or permitting automatic retry after
uncertainty. Bitcoin Core acceptance may change before submission;
its send response does not imply confirmation. No completeness claim
from two index sources; later deposits remain recoverable.

References:
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/sendrawtransaction/
