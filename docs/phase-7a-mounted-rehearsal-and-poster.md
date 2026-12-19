# Phase 7A — mounted deployment rehearsal, restricted RPC and public poster

Owner approved Phase 7 development and pre-launch validation on 19 Dec
2026, preserving owner-only deployment. No VPS, DNS, existing services,
mainnet transaction, wallet, new node, capacity purchase, or live launch
is authorized. Repository remains draft PR #2.

## What changed

- Separate credential-based Core transport with explicit network and
  operator gate; dedicated username, high-entropy password file restricted
  to its account/root, no symlink, no environment or HTTP credentials from
  the browser; fixed loopback destination and exact method/parameter
  restrictions. Startup checks synced chain, one fully validated chainstate
  and stable tip before accepting work. Probe a single harmless but
  disallowed RPC privately and require Core's HTTP 403, not just the app
  allowlist. The private startup probe verifies the configured test user's
  whitelist is active, not an exhaustive proof of production permissions.
  Mainnet transport is read-only, not wired to any service or UI.
- Mounted regtest service via actual local nginx in CI, separate
  /fundraiser/ route (tentative alignment with existing path-based nginx),
  canonical loopback proxy host and same-origin checks, no forwarding of
  browser cookies/authentication/client IP or other request headers,
  precise API/static allowlists, no generic RPC endpoint, no public
  snapshot scans. No public DNS or live nginx integration.
- Dedicated regtest Core username using rpcauth and rpcwhitelist; default
  whitelist policy explicitly permits the disposable independent oracle
  cookie only for test purposes. Regtest fixture providers operate
  entirely inside the runner; raw parent lookups use the limited credential.
- Operator-owned stop marker disables all new candidate work and checks
  at the boundaries of ongoing work; admission limits retain scope from
  6F. nginx test edge rejects oversized bodies and excessive requests.
  Both browser-backed and independent verification paths remain distinct.
- Proposed service hardening/CPU/memory budgets in
  infrastructure/rehearsal/fundraiser-service.policy.md (documentation,
  not installed systemd service). Whole-host peak load remains untested.
  Verify units, cgroups, Core/other product health and edge behavior before
  any launch. Rate limit/CPU/memory values are conservative trial choices
  not guaranteed throughput.
- Public poster: lead with cause title, beneficiary, centered large photo,
  story, release and target; align funding and tracking QR in symmetric
  columns. Use exact audited Retail logo at its original pixel size in bottom footer (the smaller trial failed independent website QR decoding),
  with clear website/creation attribution rather than brand-led header.
  Web application header retains its official branding. PDF/PNG and
  public text keep the existing funding/tracking payloads and disclosures.
  Regtest warning remains at top and example.invalid remains deliberately
  nonfunctional; no live funding addresses or hosting. The brand artwork
  includes a small separate website QR, clearly in the footer. Owner to
  visually approve before final launch.

## Evidence and remaining gates

Unit regression includes private credential mode and symlink, whitelist
negative probe, mainnet write rejection, network/chainstate/tip gates,
mounted route origin and no generic RPC, and stop-marker behavior. CI
runs mounted browser and isolated Core lifecycle under nginx; confirm
both workflows, synthetic receipt, body/rate limits, QR decode in actual
PDF/PNG and privacy trace. Local CI deployment rehearsal is not actual VPS
resource profiling or a security audit by an independent human.

Remaining: separately reviewed production mainnet signing/relay and UI
activation (not yet added); dedicated credential installation and
production-side whitelist reconciliation (Core restart implications,
existing Retail/Professional credentials must be preserved); staged
resource measurements; fixed production site routing and security review;
owner poster approval and physical iPhone/desktop full lifecycle; separately
approved small real-Bitcoin pilot; owner-controlled main branch merge and
deployment. No live service change based on this development milestone.

Reference: https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/getchainstates/
Reference: https://github.com/bitcoin/bitcoin/blob/v29.0/src/httprpc.cpp
Reference: https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html
