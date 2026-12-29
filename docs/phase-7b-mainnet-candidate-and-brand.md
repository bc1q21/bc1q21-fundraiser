# Phase 7B — Fundraiser brand and inactive mainnet-shaped candidate

Owner approved development, not production activation or deployment.
The cause remains the focal point. The public poster footer and Fundraiser
application use the Fundraiser-specific asset. Only the Retail heading area
(x 0–310, y 0–43 inclusive) was changed in a deterministic composite of the
owner's existing 375×211 logo. The exact original font source was not
available; DejaVu Sans Condensed Bold, sampled blue, is an approximation.
The original asset remains untouched. Pixel comparison outside that
rectangle (including the original QR, “Powered by”, shield, and wordmark)
returned zero differing pixels. The original and derived PNG hashes are
pinned in regression tests. The app link and poster link still point to
bc1q21.com; no white-label change to Professional or Retail.

## Candidate code (not live)
- Explicit, separate mainnet-only scoped local signing and receipt validation,
  retaining the same CLTV, P2SH and deterministic key paths as regtest. The
  initial funding review/signing pins the fee address verified against the
  Retail baseline, exactly 1,000 sats setup fee, minimum 10,000 sats
  contribution and explicit mining-fee cap. No service fee at release.
- Scope review binds exact inputs, destination, fee, tip and reported counts.
  Re-review on changed scope. Explicit limited-coverage approval required,
  no completeness claim, no pending inputs. Up to 25 reported confirmed
  candidates verified per server window, repeated claims/rechecks allowed.
  No automatic sweep or promise of all deposits. Keep independent backup.
- Mainnet-shaped read-only service factory includes validated chainstate,
  stable synchronized tip, bounded two-provider enumeration, exact Core
  point checks and confirmed funding receipt, operator gate, stop switch,
  shared single slot, rate/deadline bounds, no scanning or generic RPC.
  No public route or mainnet credential installed. Restricted mainnet
  transport remains read-only; submission deliberately unavailable.
- Browser smoke exercises actual synthetic mainnet and regtest encoding
  and signing without submitting or requesting public indexes. Unit
  fixtures simulate the mainnet Core/index responses, no real coins
  or actual RPC. Existing real regtest lifecycle remains the independent
  consensus and mounted HTTP rehearsal.

## Limits and next gate
This is a mainnet-shaped candidate foundation, NOT production-ready or a
live mainnet browser UI. Remaining: reviewed mainnet preflight/submission
transport and activation wiring, including same-origin public UI and
receipt-specific error/uncertain-broadcast UX; dedicated mainnet credential
policy and resource/restart impact on Retail and Professional; physical
iPhone and desktop tests; independent security review; owner-approved
pilot; owner-only final merge/deployment. No VPS change, extra node, DNS,
new capacity, deployment or live mainnet activity authorized or performed.
Core's gettxout verifies a particular unspent output and excludes mempool
spends when include_mempool=true; it is not address enumeration. Two index
providers can omit the same output, so the candidate makes no full coverage
claim. A future submission path must explicitly test acceptance and
revalidate before broadcasting.

References:
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/sendrawtransaction/
