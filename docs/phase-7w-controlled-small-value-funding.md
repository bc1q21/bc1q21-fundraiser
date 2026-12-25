# Phase 7W — one controlled small-value owner funding pilot
Owner closed 7V and authorized 7W (PR #2 comment 7899275810). Owner then
approved exactly 15,000 sats (0.00015000 BTC) from an existing personal
BlueWallet on-chain wallet, with an initial wallet mining-fee ceiling of
2,000 sats. The recipient is the previously verified temporary P2WPKH
funding address, not the CLTV contract or platform fee address. The owner
checks the exact address against the 7V accepted offline page record and
checks output and fee in the source wallet before voluntarily broadcasting
one transaction. No second deposit, fee bump/replacement or retry without
review. The temporary money is spendable by the separate BIP84 receive key
at m/84'/0'/0'/0/0 derived from the verified recovery; the CLTV key is
m/84'/0'/0'/1/0. If pilot work must stop, retain the offline recovery and
use an independently verified local recovery path under owner control;
never import the real words into the VPS, chat, or an online website.
The planned next contract contribution is 10,000 sats, setup fee 1,000,
with up to 2,000 sats for the subsequent mining fee and change retained
under the owner's temporary key. Those later outputs and fees are not
authorized for signing or broadcast here.

Only after the source wallet reports one confirmation and the owner
supplies its public transaction ID may the supervised receipt run.
The fresh request uses the exact historical 7V enrollment digest the
owner accepted (not public repo data) and the exact source-wallet txid.
Revalidate original enrollment canonical bytes with original creation time,
bind digest, verify current release date and historical age, and impose a
fresh <=20-minute observation deadline bounded by the release locktime.
Require same synchronized tip and two agreeing indexes, exactly one
reported confirmed output, no reported pending/unverified outputs, exact
15,000 sats, exact txid, confirmed unspent non-coinbase row and V2 reader's
Core-verified raw parent and outpoint. No full balance/completeness claim;
an index can omit an output. Do not print the raw transaction or addresses
in the result. The receipt is not sufficient to authorize a new spend;
fresh scoped snapshots, offline signing and independent V2 writer
preflight/approval remain later gates. If the deposit is unconfirmed,
wrong, duplicated, observation unavailable, interrupted, or release
date reached, stop and reconcile rather than retry or send more.

Impact: no changes to deployed V2, its original hashes, Retail,
Professional, Core configuration, credentials, nginx, or public routes.
No new persistent state, writer or signing path. The 7V supervisor gains
an explicit internal observation callback and deadline, with unchanged
unfunded CLI semantics; the separately pinned 7W helper uses the same
temporary reader-only unit, resource controls, permission revocation,
unload and product checks. No private recovery moves off the owner device.
Unit tests validate the historical digest/date, exact receipt, mismatches,
pending/extra/wrong amount, denial and one enrolled read, and existing
regressions cover the original actual socket, Core checks and browser
release. No live funding or VPS actions by CI.
