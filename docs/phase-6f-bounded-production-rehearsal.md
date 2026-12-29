# Phase 6F — existing infrastructure production architecture rehearsal

Owner approved the expressly provisional two-provider + Core configuration
and development/controlled testing on 2026-12-19. This is NOT an approval
to activate mainnet, install a service on the VPS, merge, deploy, modify
Retail/Professional, connect Start9 or purchase capacity.

## Scope and trust

The proposed normal workflow uses two separately operated address-index
services (Mempool and Blockstream), corroborating the reported view at a
stable Core tip. Core verifies each selected confirmed output, not the
completeness of the list. A common omission, pending donation, output
outside the window, or later donation can remain. Never display zero as
proof of an empty contract; recommend independent recovery using the
private package and a trusted complete source. No public full UTXO scan,
mempool enumeration, arbitrary RPC, or automatic fallback to a single
source. User signs locally. Initial setup contribution minimum 10,000
sats, one separately reviewed 1,000 sat service fee; subsequent claims
pay mining fees, not another service fee. No campaign hosting, private
data collection, database or automatic release.

The isolated candidate extends limited-coverage policy to initial
funding: explicit acknowledgment alongside normal amounts approval,
exact reviewed input scope and tip rechecked before signing. If scope
changes, invalidate review and both approvals. Missing funding
remains in the temporary unlocked funding address; recovery package
must be retained and unused funds independently checked/reclaimed before
private words are passed on. Confirmation of the setup does not depend
on either address index reporting the initial gift: check the exact
locally signed transaction ID and output 0 via Core, confirm unspent
status, script, amount and stable tip, and compare the signed fee output.
This confirms the specified output, not address balance or all donations.

## Isolated candidate and bounds

An explicitly approved, branded regtest-only candidate is required.
Normal static/offline/regtest modes retain their existing operation. No
production adapter or mainnet signing activation is introduced.
Funding-window, release-window, receipt, tip, preflight and broadcast
share one active slot; no queue or automatic retry. Exact public
schemas. Snapshot unavailable in candidate mode. Limit attempts
in rolling windows: conservative rehearsal defaults 2 lookup
starts and 12 other starts per 60s, window <=25 selected outputs; tests may
accelerate time or lower window for deterministic lifecycle exercise.
A lookup consumes at most 105 Core calls and 37 provider requests;
other calls use at most 6 Core calls (including repeat preflight before
broadcast). Limit 10,000 reported rows, 8 MB raw parents, 18 MB lookup
response, 100 kB raw signed transaction and 40s operation target. RPC
transport has a per-call timeout; uncertain transport failure latches
admission closed until operator investigation/restart. An adapter that
has not settled keeps the slot held. Both parallel index requests settle
before completion. Kill switch is checked before and after operations;
cannot retract a broadcast that has already been submitted. No public
reset. Definite missing historical parent response may use the approved
raw-parent service with Core ID/script/amount verification, never single
provider enumeration. Limits are not yet validated as live VPS capacity.

## Production shape, awaiting separate approval

Baseline supplied by owner: two vCPUs, 7.8 GiB RAM (6.3 GiB available),
99 GiB disk available; 96–98% CPU idle during sample; synchronized
validated pruned mainnet node, no configured indexes. Snapshot of idle
capacity is not a peak-load benchmark.

- Single dedicated Fundraiser process/user with enforced service
  resource caps, loopback listener and exact allowed routes; reject
  oversized bodies, concurrency and abusive traffic at edge. Shared
  admission across its operations, no cross-process assumption.
  Reserve Retail and Professional capacity; independent stop switch
  must leave both existing products and Core untouched.
- Separate minimally authorized Core RPC credential and method allowlist
  (no wallet, scan, mempool enumeration or arbitrary commands); validate
  synced mainnet chain and validated chainstate before enabling. Keep
  node and RPC private. Review Nginx isolation, CSP/SRI and no access
  logging of transaction bodies, recovery material or addresses.
- Review fixed public HTTPS provider limits/terms, privacy and downtime.
  Providers see requested public addresses; no campaign story, photo,
  beneficiary links, recovery words or unsigned private material.
- Demonstrate resource limits and fail-closed operation in a controlled
  deployment-shaped environment; no new hardware assumed. A shared
  resource limit is not proof Retail/Professional cannot be impacted.
- Independent security review, final cause-first poster/branding,
  physical mobile lifecycle, separate controlled mainnet pilot and
  owner-only deployment approval remain required. Do not launch if
  these safeguards cannot be validated with the existing infrastructure.

The automated test suite covers candidate bounds/kill switch, exact
receipt, default mainnet refusal, explicit partial-scope funding and
review invalidation. The connected regression runner is configured to
exercise the entire lifecycle against disposable Core regtest and two
local HTTPS-shaped fixtures, including hidden initial funding, index
omission of the exact receipt, immature/pending claims, provider
disagreement/outage and repeat claims. Independent test-oracle scans are
outside candidate code and used solely to reconcile synthetic receipts.
No new live provider traffic or production-node activity is needed for
this rehearsal. CI outcomes must be inspected before closure.
