# Phase 7D — production submission architecture (regtest rehearsal only)

Dale approved closing Phase 7C and proceeding with 7D. Phase 7C closed
as a development milestone: 113/113 local tests and both full GitHub
checks passed at dca5bbe23f08485dd2e5771bd3eec4b74cbc5ddf. Authorization
covers development and controlled isolated testing, not merge, production
deploy, live credentials, Core/nginx restart, mainnet pilot, Start9
connection or capacity purchase. Retail/Professional and VPS untouched.

Review inputs: approved 6E/6F provisional verified-output policy; 7A–7C
code and evidence; 2 September 2026 server/deployment overview; owner
19 December VPS inventory; Retail nginx reference inspected read-only at
e0dc9a47bb8aa08f079d913edc699078c11ab22e (blob
3148c735f6992a138464591d9b9a7780f6a6c045). Reference uses canonical
https://www.bc1q21.com and path routing to /app/ and /bitcoin/.
It is not proof of current effective live config or Professional routes.

## Implemented

- Dedicated role-separated authenticated Core HTTP adapter for disposable
  regtest only. Reader: getblockchaininfo, getchainstates, validateaddress,
  getblockhash, getrawtransaction (block-constrained), decoderawtransaction,
  gettxout (include mempool spends). Submitter: getblockchaininfo,
  getchainstates, decoderawtransaction, testmempoolaccept, sendrawtransaction.
  Distinct credentials and private files. Startup must prove validated
  chainstate/stable tip and actual Core HTTP 403 for harmless out-of-role
  RPCs. Core whitelist controls method names; the adapter enforces exact
  parameter shape, single raw tx <=100 kB, fixed maxfeerate 0.01 BTC/kvB
  (1,000 sat/vB) and send maxburnamount zero. Negative probes are not
  exhaustive permission proof. Prior mainnet adapter remains read-only.
- Single active slot for all operations, no queue; bounded rolling write
  admission eight starts/min; up to four volatile preflight entries,
  90s expiry. Each entry binds hash of exact signed bytes, txid, fee and
  anchor, no raw transaction retained or client identifier. Separate
  signed transactions cannot overwrite one another's approval. Same
  exact bytes share an approval. Consume approval before submit; verify
  exact bytes, decoded txid/vsize, fee, stable validated tip and acceptance
  again; explicit approval required. Fee-rate and burn caps fixed.
  Disable operator switch clears pending approvals when observed. An
  off/on toggle could go unobserved: stop the service before reopening.
- Durable empty safety marker in dedicated mode 0700 state directory,
  created exclusively and fsynced with directory before send. Exact
  successful returned txid clears it. Crash, uncertain send, mismatched
  reply leave writes disabled on restart. No public reset or retries;
  receipt checks remain possible. Marker has no address, txid, raw bytes,
  private keys, campaign records or timestamp field; filesystem metadata
  indicates a submission attempt. Not a campaign database or transaction
  journal. Filesystem/storage failures are not absolutely preventable.
  Operator must investigate independently before clearing it. Restart
  also drops volatile rate counters/tickets; no automatic restart.
- Tests: schema, fee caps, role separation/negative probes, independent
  bounded preflight slots, expiry, changed tip/fee, busy, stop, persistence
  and lost response. New isolated actual Core test exercises both roles,
  initial gift, two later deposits, pre-maturity refusal, mature release,
  exact receipt, one fee, restart interlock. Existing actual Core/browser/
  nginx and offline regressions remain. No mainnet transaction.
- No public listener or mainnet writer startup. 7C synthetic browser
  rehearsal remains separate. Actual gated mainnet coordinator and UI
  activation, deployment wiring and limits require further review.

## Capacity and impact assessment

See [deployment review](../infrastructure/production-candidate/deployment-review.md).
No new node or index. Proposed separate unprivileged process on existing
VPS: 25% of one CPU (12.5% of 2-vCPU host), memory high 192 MiB/max
256 MiB, Node old heap 128 MiB, 32 tasks, 128 descriptors. These are
initial conservative trial settings, NOT measured safe production sizes.
Limits on Fundraiser alone do not cap Core load. Mainnet-shaped lookup
bound 25 outputs, 2 starts/min, <=108 Core calls and 37 provider requests
each. Other reads 12/min <=7 Core calls; writes 8/min <=9 Core calls.
Upper accounting bound 372 Core calls and 74 external requests/min,
not measured throughput. Lower bounds if necessary. One active/no
queue, 40s operation target, 5s per RPC, bounded response sizes, no scans,
reindex or new index. Host idle snapshot is not a peak load measurement.

No campaign hosting, database, signing keys or story/photos/links sent
to server. Public addresses and signed tx do traverse network, public
providers see addresses. Browser deletion cannot guarantee erasure of
RAM, cache, downloaded files, OS swap or network metadata. HTTP Origin
is not authentication; a public endpoint can be abused for already-signed
non-Fundraiser transactions. Rate/size/capability controls mitigate but
do not eliminate this; independent review must decide whether a further
Fundraiser-specific transaction shape guard is needed.

## Remaining gates

Sanitized read-only inventory as needed (Core version, service and port,
whitelist policy, runtime, headroom), not raw config, logs or credentials.
Reconcile existing RPC users/defaults before any approved restart.
Separate approval for actual mainnet activation configuration, resource
measurements and VPS staging. Verify Retail/Professional health before,
during and after; no stress/scan without separate permission. Independent
security review, physical iPhone/desktop lifecycle, explicit owner
approval of small real-Bitcoin pilot and final merge/deployment remain
required. Never treat two provider agreement as exhaustive discovery.

References:
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
- https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/sendrawtransaction/
- https://github.com/bitcoin/bitcoin/blob/v29.0/src/httprpc.cpp
- https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html
