# Phase 7V — controlled live pilot preparation

Owner authorization: draft PR #2 comment 7898734831, 20 December 2026.
7U closure follows the successful owner terminal readback (comment
7898697153). Exact deployed V2 manifest remains unchanged. No actual
funding/signing, writer activation, approval credential, restart,
transaction, public route, merge, deployment or public campaign.

## Actual owner-only enrollment and read-only operation

- Open the distinct, reproducibly built local HTML directly from disk
  in a secure browser; network CSP denies connections, forms, remote
  assets. Generate a fresh mainnet recovery (12 words) and future date,
  constrained to the next 14 days. Date is initially checked against the
  local UTC clock and independently checked against actual chain MTP
  by the reader. Save the genuine private recovery; reimport must match
  every field. It is not a disposable rehearsal file. Keep it in secure
  offline storage; do not send it to any server, chat or third party.
  No sign/send API or UI is supplied. The key generation implementation
  is the exact existing reviewed engine portion; the builder excludes
  its transaction review/signing functions.
- Only the single compact ASCII public enrollment is transferred to
  the normal-account SSH prompt, never the private recovery or words.
  It includes the two public addresses, date, public key, redeem
  script, fresh request ID and time. The owner's SSH session and sudo
  authorization are the authentication boundary; JSON alone is not
  authentication or proof of common private-key ownership. The root
  tool opens one fixed owner-owned 0600 single-link file under a 0700
  directory without following a symlink, verifies identity before
  and after read, strict canonical key order/serialization, time bounds,
  mainnet v0 P2WPKH checksum, compressed curve point and exact
  locally reconstructed CLTV redeem script and P2SH address.
- Explicit owner choice to run the one supervised reader means consent
  to sending the funding address to two external index services:
  mempool.space and blockstream.info. Neither receives the private
  recovery, contract descriptor or owner's local computer IP from the
  VPS tool. They can observe the VPS address and funding-address query.
  No other address, arbitrary RPC, destination, writer method or
  signed packet is selectable. The reader receives only its reader
  credential; preflight route refusal is tested using an empty request.
- Before start verify exact installed V2 and disabled root-only V1,
  previous stage/runtime, restricted Core roles, collision-free
  unit/permission/state and shared host health. Lock the private
  release directory. Activate the exact bounded transient reader-only
  review unit with only read permission. Obtain one mainnet tip and
  one funding window; require exact same hash, height and MTP, both
  indexes agree, zero reported confirmed/pending and zero verified
  outputs; never claim completeness. Reject a nonzero or unavailable
  window. Monitor resources and existing products as in the supervised
  fixed reader observation. Revoke permit, verify denial, stop/unload
  unit and remove temporary control paths, regardless of ordinary
  success/failure. No restart of Core. SIGKILL or host failure is
  not catchable; do not proceed until manual reconciliation if interrupted.
- Return only the correlated public aggregate, not addresses or any
  private data, and V2/product postchecks. The offline page accepts the
  exact request ID and SHA-256, fresh matching observation, zero rows
  and incomplete coverage; this is not cryptographic proof of VPS identity.
  The request expires in 20 minutes and readback in 5 minutes.
  Keep the page open until readback is verified. Do not fund anything
  in 7V. On any error, stop and report sanitized status; no repeated
  observation without review.

## Verification and next gate

Targeted JS/Python validation tests and actual offline Chrome download,
reimport, public handoff and readback using disposable generated test
keys only; actual systemd private V2 reader socket against synthetic
RPC and empty indexes, no live addresses or transactions in CI.
Existing regressions remain unchanged except additional targeted checks.
The owner must complete the real offline enrollment, one approved
unfunded live read, and matching offline readback before 7V closure.
Next: specific low-value funding of the owner-controlled temporary
funding address, fresh verified snapshots, offline signing, independent
operator review and separately approved exact V2 writer preflight/send.
The live enrollment file deliberately cannot perform those actions.
