# Phase 8A — confirmed funding reconciliation and release preparation

Owner approved 7Z closure and 8A on 2026-12-21. This is a read-only operation,
not release approval. Private initial funding accepted by mainnet and owner
supplied independent public explorer confirmation in block 981092. Actual
transaction, enrollment and raw identifiers remain in owner-controlled
handoff. No public app deployment.

## Exact local Core reconciliation

No private recovery file or signed packet is needed. The previously
independently inspected exact funding txid and signed-hex digest, public
enrollment digest, source txid, and owner-observed block height are supplied
to one checksum-pinned normal-account to root command. Read-only Core
credential stays root-only; no writer/approval/control/socket activation.
Existing root-only credential/config, V2 runtime and disabled V1 backup,
role separation, no private unit or job, host resource and product latency
checks before and after. Permit only precisely checked retained service-owned
marker as in 7Z postchecks; hold private release lock and verify exact marker
identity remains untouched. No marker removal now: retain the lock until
separate owner authorization and fresh release reconciliation.

- Reader requires fully validated synced mainnet chain, same tip before
  and after bounded local checks.
- Exact original source gettxout with mempool included must be spent;
  contract vout 0 must be confirmed, unspent, non-coinbase and exactly
  10,000 sats to independently derived P2SH CLTV script. Confirmations and
  chain height must derive the owner-observed block height.
- Fetch block hash at that exact height and raw transaction with exact txid
  and explicit block hash (recent block expected on pruned node). Compare
  signed-hex SHA-256 and independently inspect exact three outputs, source
  and ECDSA signature. This verifies the setup fee, change and mining fee
  without demanding those separate outputs remain unspent forever.
- No generic RPC method or transaction acceptance/broadcast in this helper.
  Any mismatch, unavailable block, chain change or stale time aborts.
  Output only public receipt/accounting, maturity status and retained
  marker/health evidence.

## December 23 release gate

Original CLTV lock is 2026-12-23 00:00 UTC (December 22 18:00 UTC-6).
Bitcoin uses median time past rather than local clock time; the release
transaction must wait until validated chain MTP advances strictly past the
locktime (BIP 113), and Core must still accept the exact signed release.
No attempt before then. No automatic timer, signer or release service.
The original private recovery JSON remains offline with owner; no second
funding or new keys needed. At release, owner chooses and explicitly
approves an exact recipient address and mining fee; confirm one exact
funded outpoint, build a reviewed offline spend with CLTV locktime and
nonfinal sequence, recover+verify the original key locally, sign without
broadcast, independently inspect the exact release; new current Core
preflight and fresh separate live broadcast approval. Before enabling the
new one-shot writer, perform fresh confirmed reconciliation and only with
owner-approved scoped marker archival retain durable original funding
evidence without reviving stale permissions. Never clear marker merely
because of time or a public screenshot. Later mined release confirmation
and final security/regression review precede public release authorization.

Bitcoin Core getrawtransaction explicit block hash reference:
https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/getrawtransaction/
Median time past: https://bitcoin.org/bip/113/

## Verification

Focused local tests: exact confirmed receipt, wrong/missing outpoint or
confirmation, block height, digest, signature, chain change and denied
writer/wallet methods. All synthetic; actual confirmed reconciliation
awaits owner. No installed code, configuration or credentials changed.

## Formal closure

Owner executed the exact checksummed 8A reader on 2026-12-21. All 17
checksums matched. Core confirmed the original source spent and exact
contract output unspent (10,000 sats; one confirmation at height 981092),
signed digest matched, all four amounts reconciled, maturity false.
Quiet resource baseline and Core/Retail/Professional V2 postchecks
passed. Pending marker retained; no signing, approval, unit or spend.
Evidence: PR #2 comment 7920716354. Full regression runs 50857592492
and 50857611622 both completed successfully. Owner approved formal
closure and proceeding to 8B preparation, not transaction signing/send.
