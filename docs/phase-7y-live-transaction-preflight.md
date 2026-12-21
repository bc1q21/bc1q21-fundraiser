# Phase 7Y — final controlled mainnet transaction acceptance preflight

Owner authorized 7X closure and 7Y preflight only on 2026-12-21. No broadcast
authorization. The exact signed packet, canonical txid and transaction-hex
SHA-256 passed the independent 7X inspection. It remains private.

## Scope

One explicit sudo execution of the pinned new Python helper. It re-verifies
the signed packet and independently derived signature, exact enrollment,
source outpoint, operator-approved txid and digest, fixed input/output amounts
and release date. Read the exact existing root-only Core credentials in place
after validating the previously installed V2 files, service absence, config
and role separation. No writer unit or permission, approval credential,
root configuration change, service restart, public route, new external index
lookup, private backup, wallet RPC or send capability. This root-only
acceptance test deliberately does not arm the application writer: the only
submitter methods are chain readiness, decoding and a single
testmempoolaccept, and the reader can check only the exact original outpoint.
Both credential resources remain confined to root and the localhost node;
existing role permissions are unchanged. Privileged administrators and the
node remain trusted; the helper is not a sandbox against root concurrency.

Use the already verified packet, received through authenticated owner SSH in
a mode-0700 temporary owner directory, with no sensitive bytes in command
line arguments or public logs. Restrict packet and enrollment files to 0600,
no symlinks/multiple links, bounded and unchanged during read. Remove the
spool on normal/failed remote command exit. A connection loss before the
second authenticated operation or abrupt host interruption can leave a
private temporary spool; reconcile it before retry. No automatic retry.
Check all helper hashes before executing privileged code.

## Exact check

- Mainnet pruned fully validated chainstate, synced blocks/headers and
  bounded median-time age; require the same tip before and after.
- Existing restricted reader gettxout with mempool inclusion, exact
  original script, 15,000 sats, positive confirmations, non-coinbase,
  matching tip, unchanged before and after.
- Decoder must reproduce exact independently checked txid and wtxid;
  virtual size at most 195. Submitter calls testmempoolaccept once
  for the exact signed bytes, existing 0.01 BTC/kvB maximum fee rate,
  require allowed, exact txid/wtxid/vsize and 585-sat base fee. Bounded
  local RPC calls (10, 40s); reject any mismatch, change or deadline.
- Recheck V2, legacy Core, Retail, Professional, role separation,
  resource and latency guards. No service or permission is armed.
  Emit only reviewed txid/digest, fee, vsize, current anchor and point-in-time
  evidence of acceptance with broadcast=false. A successful test is not
  broadcast, does not reserve the UTXO and does not guarantee future
  mempool acceptance. No issuance of an approval or reusable ticket.
- Following separate owner broadcast authorization, a new current
  root-verified anchor and short-lived exact V2 approval, actual writer
  preflight, one-shot interlock and send are still required.
  Do not revive the historical review or treat this report as authorization.

References: Bitcoin Core 30 RPC documentation for testmempoolaccept and
gettxout; exact installed version and responses must meet pinned guards.
https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/testmempoolaccept/
https://bitcoincore.org/en/doc/30.0.0/rpc/blockchain/gettxout/

## Verification

Focused deterministic tests cover exact acceptance, changed chain, spent
source, mismatched value, wtxid, fee, policy rejection, RPC allowance and
repeated test refusal; exact independently inspected packet binding.
Tests use disposable synthetic values, do not contact any real node.
Actual execution remains pending owner operation. Neither app nor server
implementation/installed files change in this phase.

## Formal closure

Owner's actual mainnet result passed with the exact previous transaction:
83 source confirmations, 173 vbytes, 585 sats, same validated mainnet anchor,
allowed=true, broadcast=false. Quiet host resources and legacy
Core/Retail/Professional/V2 checks passed. Both full CI runs 50849877910
and 50849892333 passed at c7ea97a879594b8d365a866e6932f08cc6d68625.
Evidence: PR #2 comment 7919704184. On 2026-12-21 owner approved formal 7Y
closure and one controlled broadcast of the exact signed 10,000-sat
contract funding transaction, plus the already inspected fee and change.
No public launch or release transaction authorized.
