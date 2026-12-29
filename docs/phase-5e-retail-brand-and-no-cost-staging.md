# Retail header refinement and no-additional-cost staging assessment

Owner clarification, 18 December 2026: header must match the actual Retail
Gifting Wizard reference (same logo, type, colors and format; change title
to Fundraiser). Strong preference to avoid buying more server capacity.
Development and testing only; no deployment/merge, no infrastructure 
purchase, no production node scan, no actual funds or personal node changes.

## Exact asset and layout

- Unmodified `Frontend/static/img/bc1q21-logo.png` from reviewed Retail
  commit `e0dc9a47bb8aa08f079d913edc699078c11ab22e`, Git blob
  `08a6adb937d043ee24dfae8dc1fa2f1c9430ef71`; SHA-256
  `d8c415a2c21da09fb2b68e747136a78c942693913886d2226afa444d49864e24`.
  375 x 211 PNG. Asset's embedded QR independently decoded to
  https://bc1q21.com, not a payment address.
- Match Retail style: white background, original logo left at 125px height
  on desktop, bold 800 system-ui (Retail's system font stack), #375b6e
  title right, gray separator. Scale logo and title on small screens,
  retain existing creation/release actions on the row below. No font
  download or external image fetch. The exact typography can vary by
  operating system as it does in Retail.
- Shared public poster renderer draws the original logo at native
  dimensions and right-aligned Fundraiser title; gray separator and
  campaign below. Both PNG and PDF use the same canvas. PDF contains an
  additional fixed official website link over logo, no arbitrary new URI
  input. Logo's existing QR is a third informational website QR; funding
  and tracking QRs and caption alignment are unchanged. Regtest banner
  remains immediately below header. No campaign endorsement or hosting.
- Fixed same-origin static PNG route in local-only test servers, pinned
  digest checked in unit tests, entry JS/CSS SRI recalculated. Image must
  decode with expected dimensions before contract generation. Browser
  must not make external requests or send campaign data. Desktop/mobile
  geometry, correct title style and all three QR destinations in actual
  PNG and embedded PDF raster are tested. Capture only fresh blank app
  header screenshots after the synthetic workflow; no private data.
- No change to contract, signer, derivation, fees, recovery or blockchain
  discovery logic. Repeat full regression, including 1,201 outputs,
  funding-change recovery, public exports and connected/hybrid workflows.

## Staging options: spend nothing first

The production VPS is a live pruned Core server with no dedicated index.
Previous read-only capacity check showed limited CPU headroom despite
available memory/disk. A second initial block download or duplicate scan
would compete for shared CPU, disk I/O and bandwidth. Do not provision a
second node there or run an unbounded/full-set scan on production.

Preferred first option: a spare Windows PC/laptop or existing separate
machine with SSD space and suitable RAM, using a dedicated wallet-free
pruned Bitcoin Core instance, dedicated data directory, cookie and
nonstandard loopback RPC port. An existing personal Start9 node is NOT
automatically staging; do not touch its wallet services or expose RPC. No
new cloud bill if suitable existing hardware and internet are available.
Pruning saves retained blocks, not validation work or the original
blockchain download. Sync may take substantial time and bandwidth.
Read-only capacity check first; no software installation, processes,
disk changes or data download without owner consent. Provisional planning
target: >=100 GB free SSD and >=8 GB system RAM (not Bitcoin Core minimum
requirements; actual headroom and I/O to be assessed). Prefer a spare
machine with unmetered internet and ability to remain online for sync.
Do not copy production or personal wallet/node directories.

No-cost alternatives: keep full lifecycle tests in disposable regtest and
read-only live public fixtures (already automated), but these do not prove
actual pruned-mainnet full-set reconciliation or latency. A temporary CI
runner is not a credible persistent fully synchronized mainnet node under
its typical disk/time constraints. If no spare machine is available,
review other genuinely isolated donated/existing capacity before considering
a paid short-lived VPS or a separately reviewed production-only test
protocol. Neither hardware purchase nor relaxation of staging policy is
authorized.

A fast AssumeUTXO snapshot is not a substitute for independently completed
validation. Core readiness now requires `getchainstates` to show exactly one
fully validated chainstate with the same height/hash/header anchor as
`getblockchaininfo`; reject pending background validation, mismatches and
multi-chainstates. The read-only guard still requires local marker/logpath,
wallet-free fresh pruned mainnet and scan idle. This is tested with
synthetic RPC fixtures; no real mainnet scan has occurred.

References:
https://bitcoin.org/en/download
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/getchainstates/
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/
https://github.com/bitcoin/bitcoin/blob/master/doc/reduce-memory.md

## Remaining gates

Owner review of refreshed PDF/PNG and actual phone behavior, real isolated
mainnet scan, full independent security review, review of scalable public
address discovery/completeness/privacy and live pilot approval, and
separate approval of deployment. No real mainnet signing/broadcast, no
new recurring cost and no use of production/personal RPC in this phase.
