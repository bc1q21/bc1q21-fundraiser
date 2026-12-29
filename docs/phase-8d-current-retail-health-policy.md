# Phase 8D — current Retail health policy compatibility

A supervised read-only release observation stopped at the historical
`existing-product-http` guard. Diagnostic probes returned 410 for the retired
public Core route and 200 for both existing product pages. Retail's current
reviewed source (`bc1q21/bc1q21`, commit
`d39c5760186000b870616e00f014ec15c19b1c33`) explicitly configures HTTP 410
for `/bitcoin/getblockchaininfo` and `/bitcoin/scan-utxos` and tests their
retirement. The 410 is not evidence of a Core failure.

Impact: adapt only the owner release observation, preflight/broadcast and
confirmed release reconciliation's product-check binding. The historical
installers, their pins, installed V2 release, runtime unit, Bitcoin Core
configuration, roles, credentials, Retail/Professional code and existing
marker/approval/atomic journal protections remain unchanged. Require both
retired routes to return 410 (reopening either fails), the existing current
price API to return valid JSON with positive finite value and source/stale
fields, and both product pages to return HTTP 200. The price API is only a
public backend health probe; its price does not determine transaction fees or
release eligibility. Keep the exact legacy Core/service/paths/listener checks,
restricted local reader validation and writer/reader allow/deny checks. No
redirect, bypass, public endpoint reactivation or relaxation of transaction
maturity, exact outpoint, signature, approval or broadcast checks. Updated
only release-specific transitive helper pins. No private owner data in source.

Regression tests use synthetic inputs: retired routes must return 410;
reject 200/404/503 and bad price status/JSON/shape; existing local Core,
path, service, loopback, pages and credential checks still fail closed.
42 focused local tests pass across observation, release controller, confirmed
release/funding reconciliation, funding preflight/broadcast, reader installer
and reader role observation. Full CI pending. Live maturity and exact contract
unspent verification remain outstanding; no spend, new marker, service
activation, public deployment or server modification was performed.
