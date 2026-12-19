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
  not a live detector. See the subsequent corrected public-access baseline
  and exact origin below; the original inventory used a tentative wrong path.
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

The controlled code and poster work and the read-only owner inventory
are reconciled below. Formal milestone closure is subject to owner
acceptance; this is not live readiness. No actual install or activation until a separate
owner approval, exact configuration/rollback review, measured resource
limits, independent security review and physical testing. Mainnet pilot
and final merge/deployment separately approved. Provisional known-output
coverage still applies; no two-index completeness claim.


## 19 December — actual VPS inventory and Professional baseline correction

Owner supplied the complete sanitized read-only inventory, then ran a
separate ordinary unauthenticated GET of the verified Professional origin.
No install, configuration modification or restart was performed.

- Bitcoin CLI 30.0.0; synchronized validated pruned mainnet, one
  chainstate, no optional indexes. Confirm actual daemon version before
  staging. nginx and Retail active; nginx configuration test passed.
  Retail canonical /app/ returned HTTP 200.
- Two vCPUs, 6,411 MiB available memory, 98 GiB free disk, 994 MiB free
  swap. Proposed Fundraiser port not in use; existing Core RPC listener
  loopback-only. No evidence justifying additional capacity at this
  stage. This is a snapshot, not peak-load testing. Node runtime was
  unavailable on the checked PATH: qualify a dedicated reviewed runtime
  before any owner-approved installation.
- One existing named legacy RPC user/password pair, no rpcauth or
  whitelist entries or explicit whitelist default; no proposed name
  collision, includes, scoped/ambiguous auth syntax, extra Core process
  or detected auth/config/data-path CLI overrides. This is compatible
  with preserving existing access while introducing two narrowly
  whitelisted Fundraiser roles. Candidate policy: after exact effective
  configuration/credential review, explicitly preserve the preexisting
  default access (rpcwhitelistdefault=0) while restricting both new
  authenticated roles. Do not expand prior rights, change existing
  credentials or install/restart now. Verify with positive and negative
  role tests and independent existing-product health. The sanitized
  inventory is a conservative heuristic, not Core's effective parser.
- Original Professional check incorrectly targeted /professional/ and
  returned 404. Reviewed actual Professional deployer
  (blob d46dbed36573bd8f0876c6a1cd4f25b850c35915) and static policy
  (blob 0de93ff50a4a32d74f58c3cd8f58fe285a77036c): canonical
  https://professional.bc1q21.com/index.html. The December 14 protected
  reference was superseded by the owner's separately approved December
  15 public cutover (owner-reported eight passing checkpoints) and
  December 16 launch acceptance, as recorded in the separate Professional
  project. PR #48 introduced explicit protected/public deployment health
  modes (merged commit b9e6a7866a4bbbfd7a85bf0bff578dc228542e8a);
  that source alone did not perform the public cutover. Current owner
  follow-up returned HTTP 200 at the correct origin, consistent with
  that accepted public baseline. This is a single observed page status,
  not fresh complete artifact/headers/access-policy verification. The
  initial 404 and stale 401 expectation were inventory mistakes, not
  evidence of a Fundraiser-caused outage/authentication change.
- Corrected fixed health URL and added Professional server-name hint;
  disable curl startup config for anonymous inventory GETs. No production
  application/runtime changes. Five synthetic inventory tests pass.
  No need to rerun the owner inventory just for the URL correction:
  the separate correct-origin observation supplies that datum.

Phase 7E development and read-only reconciliation are complete within
this scope, pending formal owner acceptance. Preserve the existing public
Professional and Retail baselines and protected operator/deployment
boundaries. Actual deployment configuration, measured performance,
security review, physical lifecycle, separate owner-approved mainnet
pilot and deployment still outstanding. No Fundraiser activation, merge,
new node or capacity purchase authorized.

## Formal Phase 7E closure

Owner approved closure subject to final CI and authorized 7F preparation.
Both full checks completed successfully at reconciled commit
a27d618430c5bb5fb4ac2fa4348d2ea327c1a472:
[push](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50552016486)
and [PR](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50552020026).
119 JavaScript and five synthetic inventory tests locally. Phase 7E is
closed as a development/read-only inventory milestone; not launch approval.
No service install, actual resource test, mainnet spend, merge or deploy.
