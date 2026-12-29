# Phase 7K — private integration preparation

Owner approved Phase 7J closure and development/testing of the next
private integration candidate, 20 December 2026. No authorization to
install on VPS, create writer credentials, restart Core, add nginx
routes, merge or deploy. The installed immutable 7H release and
existing reader configuration remain untouched.

## Permanent reader credential handling

New server/systemd-reader-credential.mjs integrates the verified ACL
policy in server/restricted-core-rpc.mjs (privateReader=true only,
mainnet read-only, fixed 127.0.0.1:8332 and credential path
/run/credentials/bc1q21-fundraiser-private.service/core-reader).
Only root-owned regular 0440 file on read-only credential mount and
exact ACL granting root owner and effective service UID read access,
no group or others, accepted. Wrong context/path, ordinary credential
files with apparent group access, invalid ACL, missing Python/metadata,
unsafe directory or wrong role fail closed. No credential contents
copied or logged. Ordinary credential checks remain unchanged. The new
private-mainnet-reader.mjs composes the bounded read-only candidate;
it has no listener, executable service or submission method. A future
private service requires explicit reviewed unit/control configuration.
The original 7H RPC source is archived byte-for-byte in tests/fixtures
solely to preserve historical manifest and overlay regression tests.
No historical release hash or installer was changed.

## Combined private workflow (disposable regtest only)

private-role-separated-regtest.mjs combines authentic read and
submitter RPC roles with the existing browser, exact HTTP schemas,
loopback /fundraiser/ mount, disposable nginx, two local index fixtures,
and persistent submission interlock. The new relay path accepts only
the internally branded role-separated service, not arbitrary RPC or
unbranded coordinators, and does not construct the legacy discovery
fallback. Existing regtest modes retain their behavior.

Submission is guarded by separate explicit preflight and broadcast,
one-time digest bound to transaction ID, exact fee, chain tip and TTL,
rechecked consensus/policy, fee cap and zero burn allowance. One active
operation, no queue, bounded tickets/requests; persistent empty safety
bit before submission, retained if outcome uncertain, with no public
reset. Separate all-stop and write-stop controls, including missing or
unsafe control directory, fail closed; a write stop observed by a
request invalidates volatile tickets. Operator must stop/restart and
revalidate before re-enabling submission after emergency stop; never
clear a persistent safety bit automatically. Browser continues to
retain keys locally. Regtest-only trial timing overrides are explicit
and bounded, not production budgets. The read role cannot submit; the
submit role cannot enumerate UTXOs or access wallets. The browser
lifecycle exercises funding, one setup fee, maturity, additional
deposits, multiple releases and independent reconciliation; fixed
regtest fixture outputs are not real funds.

## Tests and remaining gate

Local Node and Python automated regression suites; actual Ubuntu
systemd LoadCredential test of the new private reader transport using
synthetic mocked RPC replies and isolated network, preserving the
previous stage ACL test. CI's mounted regtest exercise now goes through
the role-separated coordinator and verifies independent write stop,
submission without preflight denial, empty safety bit on successful
submission and persisted lock; previous isolated role and legacy mount
tests remain. No new live VPS test in this phase. Production-shaped
mainnet writer transport/role and durable mainnet submission wiring,
private service installation/activation and exact nginx configuration
remain distinct owner-approved steps. No public or live Bitcoin
transaction enabled by this work. Independent security review, physical
browser test and explicit small real-value pilot still required.

## Closure — 20 December 2026

Owner accepted 7K and approved 7L preparation only. Development head
6b927c8d5b398807507335a950b60816221ae49f: push 50670436490 and
pull-request 50670443562 completed successfully. 129 JavaScript and 61
Python local tests passed; the Ubuntu credential ACL probes and real
regtest role-separated browser/nginx lifecycle passed. The latter
reconciled 94,000 sats gross, 92,100 sats delivered and 1,900 sats in
mining fees, with one initial setup fee and common-omission recovery.
These are disposable test funds, not mainnet broadcasts. Live 7J
evidence remains the fixed public fixture only, 9 verified outputs
and 318,987 sats. No new live service was installed in 7K.
