# Phase 7X — live initial fundraiser transaction, offline signing only

7W closed by owner authorization (PR #2 comment 7917785020); verified 15,000
sats in one owner-controlled temporary receive output, observed 75 confirmations.
The next proposed/owner-reviewed exact terms: 10,000 sats to the enrolled P2SH
CLTV address (original release date 2026-12-23 00:00 UTC), 1,000 sats to the
immutable setup fee address, 585 sats reserved as mining fee (3 sat/vB times
195 vB conservative bound), and 3,415 sats to the original temporary P2WPKH
address. Fee suitability must still pass actual Core mempool preflight; no
guarantee of confirmation or current fee-rate recommendation. No additional
funding, signed transaction broadcast, public website activation, writer
credential, approval, Core restart, merge or deployment in 7X.

## Exact owner operation

- Build the standalone local file from a public policy JSON containing only
  the previously accepted original canonical enrollment object/digest,
  source wallet txid and vout 0. Actual policy stays out of repository;
  CI uses disposable test keys and synthetic UTXOs. The file is hash-bound,
  vendor-pinned, file:// only, strict CSP with no network/forms/remote assets.
  Browser constructs a fresh one-use public token before loading any recovery.
- One separately owner-approved VPS reader operation pins the existing 7W
  receipt helper and V2 release without modifying either. Historical enrollment
  digest and exact txid/vout, original date, current tip and fresh token must
  match. Two separate same-tip funding-window calls must produce identical
  complete returned data for one exact confirmed unspent non-coinbase output;
  two external indexes corroborate and Core checks returned parent/outpoint.
  No completeness claim. Same supervisor resource controls, permissions
  revocation, deny-after-revoke, unload, postchecks. Only after cleanup output
  correlated public snapshot and SHA-256 to copy locally; do not post parent
  transaction data in a public register. Reject chain change or mismatch;
  no automatic retry. Five-minute review lease, twenty-minute request bound.
- Owner accepts matching public snapshot; disconnects the computer from the
  internet before importing the original private backup. The exact recovered
  public key, script, date and both addresses must match. Existing checked
  engine independently decodes parent and checks exact outpoint/amount/script.
  Display exact four amounts, three output addresses, date and coverage;
  require two explicit checkboxes. Sign only, check each output, input,
  signature and accounting and re-decode the canonical bytes. Export one
  compact local signed packet, never secret words. Expired snapshot, different
  recovery, fee or output fails closed. Signed bytes are broadcastable and
  must be kept private; no private recovery or signed file in chat/GitHub.
- Independent non-root, no-RPC operator inspection accepts the exact canonical
  signed packet through owner-controlled SSH and temporary private paths.
  Pins historical enrollment and source txid, decodes version 2 SegWit bytes,
  fixed input vout 0/sequence and three exact outputs, derives P2WPKH scripts,
  checks P2SH hash, SHA-256 digest, reconstructs non-witness serialization and
  canonical txid, verifies low-S DER/SIGHASH_ALL BIP143 ECDSA against revealed
  compressed funding pubkey using separate Python integer curve arithmetic.
  No network, approval, signing or broadcast. Output only accounting, txid,
  digest and pass. This is independent transaction/signature inspection,
  not consensus or a fresh proof of unspent status. It may inspect a historically
  signed packet before release; subsequent V2 live preflight and final send
  require a new fresh owner-reviewed anchor, actual spendability and separate
  scoped authorization. Do not reuse an expired approval or re-sign blindly.

## Impact and verification
No installed V2 file or service, existing product code, network route,
configuration, credentials or fee address altered. No persistent server writes
except owner-created temporary files removed on normal shell exit.
Targeted synthetic JS tests mutate parent, approval, policy, clock and
interoperate with the separate Python independent signature verifier; targeted
Python tests cover matching/changed snapshots, request expiry,vout and deny
probe; actual Chrome test of the reproducible offline file checks reimport,
review approvals, locally signed file export and no network. Existing CI
runs retained including actual private reader and isolated Core lifecycle.
Owner-side actual signed transaction not yet created at development close.

## Owner workflow correction

The owner accepted the exact current VPS signing review, and then reported
a failed recovery-file review. The five-minute snapshot limit likely expired
during the guided handoff; the generic error did not establish the cause.
The private, policy-specific replacement file embeds the already accepted
historical readback only for offline preparation, uses an explicitly distinct
historical-review packet scope, checks the original request against the
observation time, and limits use to 24 hours from observation and before the
release date. It displays explicit safe failure messages and keeps the file
selection on review failure. No changes to the installed reader, writer,
five-minute actual broadcast approval, fee or output policy. The independent
inspector recognizes the historical scope solely for non-RPC byte/signature
inspection. Future live preflight requires a new exact anchor and separate
authorization. Actual enrollment, readback and signed bytes remain outside
the repository. Owner reports completing local signing and saving the file;
independent real inspection remains pending.

## Formal closure

Owner confirmed the corrected private page signed and saved its local packet.
The owner-controlled Windows file picker and SSH delivery performed one
non-root independent VPS inspection. It matched all four amounts, the exact
source, canonical txid/digest and low-S ECDSA signature. No broadcast,
credential, approval, Core RPC or private service activation. Correction
commit 8dd1e230fa3dee74338fc6d4b891a1e6b51f2d42 passed both full CI runs
50847476529 and 50847492658. Evidence checkpoint PR #2 comment 7919413508.
Owner authorized closure of 7X and proceeding to preflight only on 2026-12-21.
The actual signed bytes and private recovery never entered the repository.
