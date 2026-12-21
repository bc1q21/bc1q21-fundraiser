# Phase 8B — live Bitcoin release preparation (no live signing or send)

8A closed by owner approval after successful exact confirmed local Core
readback and both complete CI runs (see 8A closure). Owner approved 8B
preparation only; actual contract remains locked. Neither original recovery
nor signed transaction is required now. No new deposit, public route, service
install, Core restart, writer permission, approval or interlock mutation.

## Prepared workflow

- One read-only root observation, using pinned 8A exact RPC allowlist and
  quiet state/role/resource checks. Revalidate original enrollment as of its
  creation time (max historical age 14 days), exact approved funding txid,
  signed hex digest, original confirmed block height/hash, original source
  spent and the specific 10,000-sat contract vout 0 still confirmed/unspent.
  Recheck output and same validated tip. Before both wall clock and consensus
  MTP are strictly beyond locktime, only WAIT receipt; no raw snapshot.
  Maturity check is BIP 113/65, not a scheduled release service. Confirmed
  raw transaction retrieved from explicitly pinned block; if the block
  changed or is unavailable, fail closed (no automatic retry).
- After release becomes eligible, owner supplies their desired mainnet
  native SegWit (bc1q P2WPKH) receive address and approves exact mining fee.
  The fee is determined using current conditions, not today's estimate.
  Existing 210-vbyte conservative planning bound; fee rate 1–9 sat/vB,
  absolute cap <=2,000 sats; stop for separate review if unavailable or
  inappropriate. No new setup fee. Exact single P2SH outpoint in,
  one recipient output out, no change. Gross 10,000 sats less fee.
- Reproducible private standalone HTML with pinned vendor code, strict CSP
  and local-file-only operation. Embed only owner-approved public policy
  (original enrollment/digest, funding txid/digest, confirmed block, exact
  recipient and fee cap); not production identifiers in GitHub. Accept only
  the matching currently mature Core readback; reconstruct exact parent
  bytes, hash and output; no claim of address completeness or outside
  index agreement. Local signing-only lease 30 min to avoid prior rushed
  handoff; fresh subsequent preflight mandatory. Disconnect before loading
  original recovery JSON, rederive original CLTV key and compare both
  addresses, date, public key and redeem script. Explicit exact output
  and limited-coverage approval required. Raw legacy single-input P2SH
  transaction with nLockTime and nonfinal sequence, one recipient output,
  independent local signature verification. Save separate signed release
  JSON; clear session and restore internet afterwards. No network/storage
  or submission path. The signed file itself is broadcastable and must not
  enter chat or public repo. No actual owner build or signing in 8B.
- Separate non-root Python legacy DER/ECDSA SIGHASH_ALL verification and
  canonical byte inspection recheck exact recipient, txid, funding vout 0,
  fee, locktime, sequence, scriptSig pushes, signature and digest.
  Independently checks serialized transaction; not an assertion of current
  spendability. An actual preflight requires fresh local Core verification
  and mempool acceptance. Preserve original pending marker until separate
  scoped archival/authorization. No automatic release or retry. Actual
  one-shot release broadcast machinery still needs its own preparation and
  explicit authorization; before public launch independently confirm mined
  release and the recipient wallet receipt.

## Impact and verification

New private-only helper, isolated engine entry points and offline bundle;
no existing production server/runtime file or contract math changed.
Synthetic tests exercise observed equality/immaturity, changed block/digest
or spent output, wrong destination, wrong key, stale snapshots, exact
amount/signature and no writer operation. Browser test exercises the exact
standalone UI, disposable keys and no network/real broadcast. Local Chrome
binary unavailable; actual browser run delegated to CI. None of this
changes the live VPS or releases any funds.

References:
- https://github.com/bitcoin/bips/blob/master/bip-0065.mediawiki
- https://github.com/bitcoin/bips/blob/master/bip-0113.mediawiki
- https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/getrawtransaction/
- https://bitcoincore.org/en/doc/30.0.0/rpc/blockchain/gettxout/

## Formal closure

Owner approved 8B closure and 8C safety/broadcast preparation on 2026-12-21,
conditional on full test success. Both GitHub workflows 50859695551 and
50859709591 completed successfully, including exact standalone offline release
browser test. All 156 JS and three focused new observation tests passed.
Evidence comments 7920966215 and 7920976105. No live VPS change, owner-side
signing, destination/fee approval, spend or marker removal occurred.
