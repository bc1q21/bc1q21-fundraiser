# Phase 6B — bounded verified-output release safeguards (isolated regtest trial)

Scope: owner approved development and testing; no authorization to merge,
deploy, use real money, enable mainnet signing or expose a new endpoint.
No changes to Retail, Professional, the VPS, Start9, campaign hosting,
service fee, script format, derivation, timing, dependencies or browser
storage policy. Continue to use the existing infrastructure for evidence.

## Coverage and recovery

Phase 6A independently verified nine historical mainnet outputs on the
existing pruned Core node. This proves their individual existence and
unspent status at the time, NOT completeness of an address balance.
Two matching public indexes can omit the same deposit, or be unavailable.
A deliberately incomplete zero view must never imply "all funds released."
A remaining output is still on chain and can be recovered by the correct
key, subject to locktime and economic/network constraints. Preserve the
private recovery package indefinitely; no assumption that contributions
stop on the maturity date. Pending amounts reported by explorers are not
verified or spendable in this trial.

The separate regtest-only window requires matching provider views and
Core tip before and after; choose the largest reported confirmed outputs
first (stable txid/vout ties). Independently validate their block anchors,
serialized parents, script, value, coinbase status and Core gettxout
including mempool spends. Require exact review of recipient, fee cap,
selected inputs, the reported counts and Core tip. The engine exports a
separate opt-in signer with an explicit incomplete-coverage acknowledgement;
the normal release, funding and change-recovery signing gates are
unchanged. Never permit mainnet or a complete-coverage claim through the
new path. All existing routes remain unchanged; no new public or browser
release entrypoint is connected. No keys, photos, stories or private
recovery material are sent to the discovery adapter.

Only the selected and individually validated confirmed rows are eligible
to be planned; immature coinbase and uneconomic rows are deferred under
existing policy. Review pendingSats refers solely to verified-but-immature
coinbase in this scope; do not label it as a full pending balance.
Reported counts are *index reports*, not verified totals. The proposed UI
must display verified batch gross, fees and net, distinguish other
reported/unverified outputs and unknown omissions, and prompt continued
checking even when the reported count is zero. Require an explicit
acknowledgement on every release; retain the recovery backup. A changing
tip or count requires refreshing/reviewing again. A change outside the
selected window during discovery also invalidates the snapshot.
Before broadcast, the test harness rechecks the review and calls
testmempoolaccept; transaction acceptance is not confirmation.

## Bounds and availability

- Regtest trial default max 25 verified outputs/window; hard max 100.
  Up to 10,000 reported rows per view, 4 MB per HTTP response, 8 MB default
  cumulative returned raw data, and a default 40-second discovery
  deadline. Provider calls max 12 + window size; Core calls max
  3 + 4 * window size. Single active call per discovery instance.
- Index enumeration remains bounded and must reconcile with reported
  stats. An oversized, inconsistent, unavailable or rate-limited response
  stops the operation; no silent one-index fallback or auto-retry storm.
  Raw historical parent lookup may use the first fixed provider only,
  verified by Core; no silent trust in its response. This is a per-request
  experimental budget, not proof of service-level capacity.
- Existing independent complete regtest scan remains available in tests
  to prove what was actually left behind; no full UTXO-set scan on the
  existing VPS. Independent offline recovery remains separate.
- Per-service concurrency, global/per-IP rate limits, retry cooldown,
  cache policy, saturation/load tests, exact body/deadline limits for
  any eventual route, and provider consent/terms and privacy disclosure
  require review before enabling that route. The trial's injected RPC
  adapter must enforce its own finite timeout; the outer deadline checks
  results but cannot cancel a non-cooperating RPC. Public indexes learn
  the queried address and service source IP; no claim of anonymity.
- Very large or dust-heavy fundraisers may require repeated user-approved
  releases, waiting for fees to fall, or an independent complete source.
  The 25-input starting window is a conservative engineering choice and
  not a supported service capacity guarantee. A production policy and
  public-facing wording remain subject to owner/security review.

References: Bitcoin Core 29.0 gettxout and testmempoolaccept:
https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/gettxout/
https://bitcoincore.org/en/doc/29.0.0/rpc/rawtransactions/testmempoolaccept/
Mempool REST API documents rate limiting (429):
https://mempool.space/docs/api/rest

## Evidence and remaining gates

Tests cover bounded lookup of 1,201 distinct synthetic parent IDs and
one pending row; verify only 25 in the default window. Simulate raw
parent fallback, full-view changes, stale/invalid data, rejection of
unapproved signing, false coverage labels, wrong networks and changed
approval. Real isolated Core lifecycle adds a two-input window, a
pending contribution and a shared omitted deposit; independent Core
enumeration proves the omitted deposit remains even though both index
fixtures report zero; restoring it enables recovery. Test disagreement,
outage, refreshed approval, preflight, exact accounting and no second
setup fee. The existing 1,201-output complete-scan lifecycle and
browser/crypto/export/regtest suites must also pass.

Before any release launch: independently review the scope and warnings,
decide how to handle common omissions (including whether an operator
index is necessary), implement and test actual browser release UI and
bounded transport as a separately approved step, verify no persistence
and all static/transitive asset integrity, pin fee address, test
independent recovery and full physical smartphone lifecycle, conduct
independent security review, review legal/privacy disclosures and
deployment gate, then separately authorize any limited real-Bitcoin
pilot. No actual deployment without Dale's explicit final approval.
