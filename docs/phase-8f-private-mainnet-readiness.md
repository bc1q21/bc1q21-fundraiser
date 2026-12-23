# Phase 8F — private mainnet integration readiness

## Owner acceptance and scope

On 23 December 2026 the owner accepted the preliminary creation and
beneficiary release walkthrough, including the latest five-step creation
flow and final claim confirmation. A brief browser page flash on Finish
is explicitly deferred until the private live review. No further cosmetic
redesign. The completed separate real mainnet pilot qualified the exact
previous owner-only funding and release transactions, not the browser
transport. The owner authorized Phase 8F, with private mainnet integration
before any customer/public launch. Actual mainnet funding or broadcast is
not authorized by this readiness check. No Retail or Professional
application or deployment change. Draft PR #2 remains unmerged.

## 8F-A: verify current baseline first

Run the new read-only readiness tool in the existing owner SSH session
with explicit sudo and pinned previously reviewed dependencies. Check
the retained V1 backup, exact V2 files, runtime and stage, locked service
account, old units/permits absent, both retained submission marker
identities and funding archive record, Core configuration/role
integrity, read-only positive and denied RPC probes, current Retail 410
policy and price API, Professional and Retail availability, shared-host
capacity, effective nginx namespace and tentative port collision.
Checks bracket the observation using a non-writing flock on the private
directory. No customer identifiers, credentials, addresses, transaction
data or nginx config are printed. The record is checked for shape and
internal consistency now and stability across the gate; this is not a
new historical receipt or wallet-balance verification. Existing
reconciliation and owner acceptance stand. Stop, never reset markers,
restart, change permissions or retry a spend, if any check is unavailable.
A clean inventory supports development planning only.

## 8F-B design to qualify separately

- Preserve the accepted appearance, Back/Continue, locally displayed
  paper-only words and confirmation dialogs, public poster and separate
  beneficiary card. Do not use the prior fixture switch as a live mode.
  Create an explicitly distinct private mainnet browser/transport build
  and reject cross-mode inputs. Serve only reviewed static dependencies,
  same-origin API allowlist, no third-party code or analytics, no storage
  of recovery words or private recovery files. Seed/signature handling
  remains in-browser. Reduce lifetime in DOM/memory; do not claim
  forensic erasure from browser/OS.
- Prefer a dedicated HTTPS Fundraiser origin for application and API
  isolation, subject to DNS/TLS and deployment-policy review. A canonical
  claim URL and QR must survive browser sessions and server updates. Gate
  every page, asset and API on the owner-only authorization boundary;
  no public navigation, no reusable authentication value in a claim
  link/QR/filename. The current loopback preview is not that boundary.
  Test unauthorized requests, cross-origin requests, cache/referrer/
  history behavior, headers and logs. Only public address and date
  belong in the claim-link fragment; no campaign database.
- Keep the prior V2 private one-shot operator intact, including its
  completed archive and pending marker. A new isolated runtime/state
  namespace and reviewed bounded per-transaction approval/journal are
  required for the browser pilot (independent funding and release
  authorization, capped values, fees, inputs, scope and validity; exact
  signed digest, expected inputs/outputs and recipient). Use separate
  read/submit roles with narrow RPC allowlists. No root or generic RPC
  proxy, no service reactivation from prior approvals, no broad public
  writer, no automatic retry for ambiguous broadcast. A later claim
  must work without the original session or creator's active browser.
- Use verified live fee estimates with reviewed limits and a stable quote;
  actual deposits verified by the restricted node, enough to fund initial
  contribution + setup fee + required mining fee. Review partial/over/
  multiple deposits and fee/tip drift; never silently deduct or leave
  unrecoverable change. Retain safe recovery independently of node
  service. Explicit user approval of changed terms before signing.
  Funding must be independently verified before poster/share. Two
  external index views plus Core verification of returned outputs
  are not proof of completeness; fail closed on disagreement or
  insufficient coverage. Bound response sizes and timeouts.
- Beneficiary locally reconstructs the contract against claim metadata,
  verifies wall time and validated Core MTP (no synthetic maturity), and
  derives the Retail-compatible BIP84 receiving address. Show verified
  quote with mining fee only, independently verify recipient/script,
  full signed transaction and consensus acceptance, reconcile exact
  txid/outputs. Use actual transaction-specific explorer link only
  after acknowledged submission; pending is not confirmation. Retain
  the later-donation path without promising completeness or automatic
  payments. BlueWallet physical-device receipt remains unqualified for
  this browser integration. No real seed in test source, chats or logs.
- Preserve independent recovery tooling and test its exact compatibility.
  Verify mobile share/QR/PDF/PNG, actual HTTPS link and print before
  qualification. If the organizer retains the words, they also retain
  spending capability; never represent the same words as exclusive
  beneficiary custody.

## Impact and regression plan

8F-A adds the readiness tool, its tests and this note, and adds the new
synthetic tests to the existing CI regression step. No change to any pinned previous artifact, browser UI, existing
production code, deployment workflow, services, secrets or environment.
Focused synthetic tests verify the pinned helper chain, archive checks,
missing/colliding markers, and edge/port blockers; run prior Python and
Node regression suites. VPS observations must be run by the owner in their
authorized session. No active integration/deployment qualification yet.

8F-B requires design review of the exact browser mode, API/authentication,
new state and authorization policy, bounded live estimates and recovery.
Qualify browser and transport in disposable regtest with real Core
including role denials, no secret persistence, exact transactions,
failure injection, changed quote, replay/ambiguous result, interrupted
funding/claim, maturity, late deposits and desktop/mobile exports. Review
actual deployment diff, immutable pin, owner-only access, negative checks,
resource limits and rollback before separate VPS deployment authorization.
Check existing products before and after. Avoid Core restart/role
revision unless shown necessary and separately approved. Do not copy
the old nginx reference wholesale or change Retail/Professional code.
No mainnet payment until exact owner-approved low-value amounts, fee cap
and new private browser release have been independently checked. Verify
actual receipt and maturity release in owner's wallet before public
launch authorization; no public page/menu yet.
