# Phase 7E — infrastructure reconciliation and Donate CTA

The owner approved closure of 7D and development of 7E. Both full 7D
regressions and 119 local JS tests passed for commit
4e5b417188ae0cb9e25bc3d1a9dbe21f13333fc7. No authorization for merge,
production access changes, live config install/reload/restart, mainnet
writer, mainnet payment, Start9 connection or new hardware. Keep all
changes on draft PR #2.

## Poster correction

Owner requested clear Donate above the contribution QR with Contribute
Bitcoin underneath. The cause-first poster remains unchanged elsewhere.
Use a 316px left QR cell with 40px header area; the 356px tracking cell
spans the right column. Both column centers and lower captions align.
Do not distort modules or reduce the four-module quiet zone. The exact
funding and tracking URI payloads, annotation count/targets, official
footer asset and all disclosures remain intact. Render from the same
browser-local canvas for PNG/PDF. Test geometry with recording canvas
and independently decode real exported PNG and embedded PDF image; user
must still verify visually and physically scan on iPhone/desktop. All
rehearsal posters are marked non-donation; no real funds.

## Existing production information and impact boundary

- Retail commit from owner inventory e0dc9a47bb8aa08f079d913edc699078c11ab22e;
  version-controlled nginx reference reviewed at blob
  3148c735f6992a138464591d9b9a7780f6a6c045. Canonical HTTPS site,
  /app/ and /bitcoin/; reference does not establish current live config.
- Professional production record (read-only review, document blob
  9c076bcde2e108ef538970dc8be87f2d0a24e78b) records Dec 14 production
  commit 1a96a03f7ecb87cbf255cad211b543e35682ddc5, 55 deployed copies,
  mainnet, owner-gated deployment, password protection and previous
  immutable release. No anonymous access change, runtime changes, or
  credential sharing; preserve this service and Retail. The record is
  not a live detector, and the exact live Professional URL must be
  verified (inventory check uses tentative /professional/).
- Previously observed VPS: 2 vCPUs, 7.8 GiB, 99 GiB available, synced
  pruned Core, no optional indexes. No evidence yet for buying capacity.
  The 7D sizing values are proposals, not installed or measured.
- New owner-operated inventory script tools/vps-inventory-readonly.py
  is read-only: captures only fixed labels, counts, booleans, sanitized
  versions, resources, Core state, loopback port status, route hints,
  HTTP status/latency. Captures configs locally without emitting raw
  configs, credentials, usernames, auth hashes, process args, IPs or
  response bodies. nginx -T checks/dumps config internally, not reload.
  At most one ordinary unauthenticated GET to each existing canonical
  site path, no redirects; may generate ordinary existing access logs.
  No scan, tx submission, wallet or authentication probe. No files
  written on VPS when pasted via stdin. Script tests synthetic parser
  input only; verify real results separately.
- Primary config summary is intentionally not an authoritative effective
  whitelist parser. Includes, network sections, CLI overrides, multiple
  node processes, non-default datadir/config, ambiguity or inability to
  inspect require local manual reconciliation. Default unspecified with
  no whitelist is different from default unspecified with a whitelist;
  do not blindly change default=0. Preserve cookie/admin and existing
  product credential rights. No raw config or passwords should be pasted
  into chat; request narrow redacted follow-up where necessary.
- Nginx route regexes are discovery hints, not effective config or live
  inheritance proof; validate exact route definitions and conflicts
  locally before staging. Probe 18767 availability, Core 8332 loopback,
  existing service health, versions and host/resource baseline.

## Closure conditions

The controlled code and poster work can be complete while actual VPS
reconciliation is still pending owner-supplied output. Do not claim live
readiness or full Phase 7E closure until we assess that inventory and
resolve uncertainties. No actual install or activation until a separate
owner approval, exact configuration/rollback review, measured resource
limits, independent security review and physical testing. Mainnet pilot
and final merge/deployment separately approved. Provisional known-output
coverage still applies; no two-index completeness claim.
