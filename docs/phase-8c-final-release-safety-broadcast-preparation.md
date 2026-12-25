# Phase 8C — final release safety and broadcast preparation

Owner authorized this development-only phase after 8B (both full CI runs
passed). Original mainnet contract remains confirmed, unspent and
time-locked in the last 8A observation. No live transaction, recovery file,
server change, archive or new permissions are authorized in this phase.

## Fixed scope

The 8C one-packet operator is separate from the 7Z funding operator and
the V2 installed code remains byte for byte unchanged. It pins the 8B
observation/independent release inspector, which in turn pin the 8A and
7Z tools. The original public enrollment digest, source txid, confirmed
funding txid/digest and block height/hash are specified in the owner-only
handoff. Later the owner confirms one native SegWit recipient, fee rate and
cap, signed release txid/digest. No actual private values in this repository.

The 8B local file requires a mature snapshot, recovers locally and signs
one release only. Independent non-root inspection matches exact recipient,
fee, CLTV redeem script, signature, input, output and txid before 8C.
A signed packet must never be pasted in chat or committed. Transfer only
by owner-controlled SSH via private temporary files, then remove them.
The original PRIVATE recovery file stays offline.

## Separate actual commands (both require owner approval)

- **Preflight only**: `--owner-approved-one-release-preflight-only`.
  Verify full original pending marker identity, installed V2, credential
  roles, quiet resources, Retail/Professional health. Fresh 8B read-only
  observation requires unchanged original funding block and raw digest,
  original source spent, exact 10,000-sat contract output still unspent,
  both wall time and validated Core MTP strictly past locktime. Then use
  the 7Y pinned packet-specific RPC allowlist with the release outpoint.
  Validate same tip, Core decoding/size/txid, mempool policy/consensus
  acceptance and exact fee; recheck outpoint/tip. No send RPC in that
  capability. Postcheck even on failure; retain original marker untouched.
  Actual approval is by owner of exact transaction and separate next command.
- **One-shot release broadcast and funding-marker archival**:
  `--owner-approved-one-release-broadcast-and-funding-marker-archive`.
  Reinspect signed packet, fresh exact original funding and fresh anchored
  preflight again under private release lock. No stale authorization.
  Reserve one exclusive root-only archive at
  `/var/lib/bc1q21-fundraiser-pilot-archive` (0700, outside runtime tree);
  write and fsync 0600 attempt record containing funding receipt without
  raw hex, exact accepted release digest/txid, public destination and
  accounting. Fsync parent, directory, record; atomically rename original
  service state directory with its unchanged empty pending marker into
  archive (same filesystem). Fsync directories; verify exact preserved
  marker inode, record and owner/mode. No unlink of original marker.
  Do not automatically roll back or delete after a failure. ANY existing
  archive (even partial interruption before moving the marker) prevents
  another controller attempt. If the archive exists without a new pending
  marker, submission is not authorized and requires manual investigation.
  This is a private controller-level guard, not a new public recovery or
  reset endpoint.
- Using unchanged V2 reviewed one-shot systemd unit and 5-minute exact
  approval bound to fresh tip + signed digest, enable ephemeral read/write
  permissions, check exact unit and resource limits, perform one socket
  preflight and one actual broadcast request. Runtime coordinator performs
  additional fresh mempool acceptance and durable new marker before
  invoking its restricted writer. No direct send RPC in the root
  controller. No retries after refusal, timeout, or uncertain acknowledgment.
  Always revoke permits/approval, stop/unload unit, verify existing
  products and roles. Preserve the archive and new pending marker; only
  acknowledge success when exact independent local readback shows contract
  source spent and recipient output value/script, acknowledgment, durable
  marker, and cleanup/health checks all pass. No auto retry even if the
  independent receipt is missing.
- Prepared a separate read-only confirmed release reconciliation. Pin exact
  release txid/digest, independently observed confirmed block height/hash,
  owner-approved destination and fee, archived exact acceptance record
  and both retained marker identities. Fetch confirmed raw bytes by explicit
  block hash, reverify legacy signature, contract source spent, exact
  recipient output confirmed/unspent, and unchanged validated tip. Keep
  funds unspent in recipient wallet until this check, then owner verifies
  wallet receipt. No change or archive deletion. Preserve
  private recovery and signed file until final reconciliation. Do not
  issue more funding, create another contract or publicly deploy without
  further owner approval. Final public launch is separate.

## Impact and tests

No change to installed V2, existing product code, public website, Core
config, credentials or persistent service. 8C source is stored and tested
on development branch only. Unit tests use exact synthetic responses and
temporary marker files: immature, altered source/anchor/fee, invalid
approval, rejected/uncertain dispatch, original marker archive identity,
interrupted archive reservation and repeat-attempt denial. Existing
regtest lifecycle and role-separated one-shot writer CI reused. Real
mainnet observation, signing, preflight, archival and broadcast still
require the time-lock to mature and explicit owner approvals. No claim of
live success in this phase.

References:
- https://bitcoincore.org/en/doc/30.0.0/rpc/rawtransactions/testmempoolaccept/
- https://github.com/bitcoin/bips/blob/master/bip-0113.mediawiki
