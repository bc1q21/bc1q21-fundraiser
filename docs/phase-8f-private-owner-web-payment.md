# Phase 8F-B — private mainnet browser payment integration, increment 2

## Status and impact

Owner approved continued 8F-B implementation after the successful
8F-A read-only observation. The previous read-only 8F-B commit
7cef18443dd275097c055f8f1750b3f90f90b779 passed GitHub's complete
regression run. This increment adds a distinct payment-pilot build and
separate local writer. No public launch, deployment, spend or change to
the VPS, existing deployed products or prior one-shot V2 state. The
original customer preview and cryptographic vendor checksums remain
unchanged. The new service unit templates are review-only.

The five approved creation stages and beneficiary page use the
existing stylesheet, official logo, photo processor, poster renderer,
PDF implementation, locally generated paper-only recovery and
contract/signature engine. The separate mainnet build does not import
fixture controls or fixture node client. Beneficiary opens the
canonical public date/address fragment from the claim card, enters
visible words, reviews verified amount and mining fee, and signs
locally. The receiving wallet is the Retail-compatible second BIP84
external address, not the CLTV signing key or funding address.
No new recovery-word download, local/session storage, campaign
database or transmission of words. Clear DOM references on pagehide
and Finish; this is not forensic memory/OS erasure.

## Private pilot differences (not public UI defaults)

- The proposed HTTPS origin remains fundraiser.bc1q21.com; not yet
  provisioned or publicly accessible. Every route requires owner
  authentication. Claim links contain public metadata only; another
  beneficiary cannot access the private pilot unless authorized.
- The reader remains read-only by default. An explicit separate
  payment-pilot startup flag serves the new customer build and enables
  only finite public signed-intent review/submission operations via
  the writer's fixed Unix socket. No generic RPC, simulation payment
  or clock override. No exposure of real funding QR unless the
  private writer reports readiness. Do not distribute a pilot poster
  or allow donations from others before separate public-launch
  authorization.
- Exact 10,000–20,000 sats initial contribution, fixed 1,000 sats setup
  fee, conservative one-input fee estimate up to 2,000 sats, one exact
  confirmed deposit. No silently accepted partial/excess/multiple
  deposits. The quote is chosen at recovery confirmation, not while
  the owner is writing down words. Once the QR is shown, the amount
  remains fixed (no automatic repricing after deposits); Back is
  disabled after exposing the payable address. If payment or fee terms
  no longer work, stop and use independent recovery. Fee estimates do
  not guarantee network acceptance. Live Core mempool admission checks
  exact fees immediately before any submission.
- Release of one verified batch <=100,000 sats, <=25 inputs, fee
  <=2,000 sats, both wall and Core time after lock. The two-index
  method does not prove the entire address balance. Later deposits
  can be a distinct claim. Neither seed-derived native SegWit address
  nor its ownership can be inferred from the separate contract
  public key alone: the browser derives both from words and the
  owner checks the output against the actual receiving wallet.
- Private pilot only: after local signing, the browser displays a
  separate exact-intent authorization panel. Copying the signed
  intent for the local VPS approval helper is explicit, not a private
  recovery file. The helper accepts no secret or caller-chosen path,
  recalculates the exact digest, displays the public summary, requires
  explicit typed digest confirmation, and exclusively publishes a
  root-owned short-lived authorization. Compare the source, receiving
  address, date, amount, fee and digest independently. Never paste
  real words or the intent into chat. Signed bytes are not secrets or
  recovery keys, but anyone obtaining a valid signed transaction may
  submit it independently of this service; keep the intent private
  until authorized. The private basic-auth credential may remain in
  browser authentication state; no claim of browser/OS erasure. The writer re-verifies Core
  and both index views independently before submission admission and
  before dispatch. If the anchor changes, stop; do not retry a spend
  after uncertainty. The public product will need its own carefully
  reviewed authorization model, not this manual root helper.

## Isolation, journal and deployment gate

New writer service is not the browser-facing process; it loads fixed
separate read and submit RPC credentials, validates role denial,
exposes only a local Unix socket in its own runtime directory, and
requires a root-owned permit. The HTTP gateway has reader credentials
only and a narrowly constrained socket client; no ability to issue or
modify an approval or journal. Dedicated service user, shared limited
socket group, private state directory, pinned release/runtime copies,
resource controls. The same reader service identity is used in two
mutually exclusive review-only unit configurations; the first
read-only template is unchanged.

Root approval binds a canonical digest of exact signed bytes, kind,
source/contract/recipient, public CLTV parameters, fee rate/amount,
input amount and chain anchor; expires within five minutes. Writer
parses exact tx, verifies scripts, amount, outpoints and parent bytes
against fresh corroborated Core-verified data, checks same validated
tip and exact testmempoolaccept fee/vsize/txid, then durably creates
global unresolved marker and permanent per-txid attempt record
before dispatch. It rechecks approval and anchor after marker,
calls sendrawtransaction at most once, and records acknowledged
txid without clearing the marker. Missing, mismatched, expired or
revoked permission cannot dispatch. Root owner must independently
reconcile actual confirmed transaction and review the permanent
attempt/accepted records before clearing ONLY the global unresolved
marker and retiring the approval. This increment does not ship a
marker deletion/reconciliation script or approve any removal.
No previous private pilot state or approvals are reused. Do not
activate until the new independent reconciliation procedure and
rollback have been reviewed.

## Evidence and outstanding work

Synthetic tests cover exact funding, beneficiary release, changed
intent/approval, no authorization, uncertain submission, restart
and repeated txid denial, late deposits, independent BIP84 derivation
and temporary-wallet recovery using test-only confirmed snapshots,
auth and strict transport, and no simulation route. The browser test
uses one isolated headless profile with DNS blocked and canonical
HTTPS requests intercepted to an in-memory fixture; no external
Bitcoin or credential access. Added to GitHub CI. Local Chrome and
bitcoind unavailable, so new actual-browser and real Core/regtest
integration, systemd/IPC deployment qualification and physical mobile
wallet/export checks remain outstanding. No claim of actual live
payment qualification. Test the exact immutable candidate with a
disposable real Bitcoin Core node and actual TLS proxy, negative
authentication and log/cache/referrer checks; verify private wallet
receipt on a physical device, independent recovery of partial/excess
deposits, exact owner reconciliation tooling, persistent state
permissions and rollback before asking owner to install or fund.

No Retail/Professional changes. No Core restart or role revision
authorized. Next gate: qualify this candidate in isolated CI and
prepare the immutable VPS deployment/reconciliation/rollback package.
Only after those checks and explicit owner approval may an actual
private TLS route and capped transaction test be enabled. Public
navigation and public Fundraiser launch are separate approvals.

Follow-up: the separate beneficiary navigation fix passed the complete
GitHub regression workflow. The subsequent reconciliation and immutable
stage-only package are described in
[phase-8f-owner-web-stage-and-rollback.md](phase-8f-owner-web-stage-and-rollback.md).
They do not authorize activation or spend.
