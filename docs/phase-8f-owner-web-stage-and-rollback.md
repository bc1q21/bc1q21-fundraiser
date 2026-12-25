# Phase 8F-B — isolated installation package and confirmation controls

The previous browser candidate's complete GitHub regression workflow passed
at cfda0aef0e67e7adfccff869916f33aba681a60c (run 51440364640).
The beneficiary test now leaves the organizer document and opens a new
document with the public claim fragment, as a separate beneficiary would.
This is a synthetic owner-browser payment test, not a real Bitcoin spend.

## Stage only, not activation

The new installer accepts the exact checksum-pinned manifest and owner-owned
0600 handoff files. It checks the existing pinned Node runtime bytes, writes
a separate root-owned immutable tree at /opt/bc1q21-fundraiser-web, and refuses
to replace an existing tree. It publishes from a temporary sibling directory
only after all digests and fsyncs pass. The stage contains approved browser
assets, narrowly scoped gateway/writer modules, local proof helpers, runtime
and review-only unit templates. No new accounts, service registration,
credentials, DNS, nginx, firewall, Core configuration, permits or spends.
No changes to the existing Fundraiser V2 or its retained pilot artifacts,
Retail, Professional or their running services. The installer must be
downloaded at an immutable Git commit and separately checksum-checked by
the owner before running as root.

Before staging: verify current 8F-A health and candidate namespace (including
both new units and state paths). Stop on resource pressure or any collision.
After staging: verify exact manifest files and runtime digest, owner/modes,
no installed/active new unit, no credentials, controls or listeners, and
unchanged neighboring products and existing Core roles.

## Private activation sequence (not authorized by staging)

1. Confirm the dedicated DNS namespace, certificate ownership, and stable
   intended public claim origin; do not replace an existing site/cert or
   publish public navigation. Validate current effective nginx config and
   base health. No Core restart, package upgrade, or changes to existing
   credentials/permissions.
2. Create a new restricted socket group and two distinct locked, nologin,
   no-home service identities. Only those identities share that group. The
   root-controlled immutable files remain readable but unwritable to them.
   Create a new root-only 0700 proof archive and a separate writer-owned 0700
   journal; neither may be reused from V1/V2. Create root-only 0700 config
   directory and root-only 0600 owner token digest, generated locally and
   never shared in chat or put in URL/logs. Only the gateway receives the
   token digest. Validate fixed reader/writer credential mounts, ACLs and
   denied RPCs on the actual VPS, without changing the existing Core roles.
3. Review exact immutable service templates with systemd-analyze verify.
   Install only new unit names, not enable or start on boot. Validate resource
   baseline and run read-only reader mode, with its root-controlled runtime
   permit; no writer yet. Verify loopback port and deny every unauthenticated
   request, including assets. Review complete real TLS edge config (exact
   host, valid certificate, no access log, no request/authorization logging,
   no proxy caching or body temporary files, bounded requests, upstream
   127.0.0.1:18767, no alternate upstream). Do not make the temporary host
   public navigation. Verify denial using actual HTTPS, correct owner-only
   access, restrictive headers, no secrets or request bodies in logs, no
   bypass by alternate host/path, and unchanged Retail/Professional.
4. Before a real payable QR is shown, qualify the exact customer payment
   candidate with an isolated real Bitcoin Core node and actual TLS proxy.
   Verify owner authorization and negative replay, sockets/roles, partial
   and excess deposit recovery, and wallet receipt independently. Then
   replace only the inactive private-reader unit configuration with its
   payment-mode template; separately arm/start the writer with its root
   runtime permit. Writer has no listening TCP port. Gateway has no
   submitter credential or proof/journal access. New writer starts with
   no unresolved marker and no approval; a real payment still requires
   an explicit exact root authorization.
5. Run a single capped owner-only mainnet gift with a short release date.
   No external donors or sharing live poster. Use disposable gift words,
   written down offline, not unrelated wallet words. Verify the actual
   receiving address in the physical wallet before authorizing release.
   Independently confirm funding and release on the owner's Core; verify
   beneficiary wallet receipt and poster/claim-card export on phone.
   Public launch remains a separate decision.

## Independent owner confirmation and stopping after an uncertain outcome

The revised root authorization helper first creates a durable, root-only
authorization record under /var/lib/bc1q21-fundraiser-web-reconciled. It
stores only minimum public transaction facts: kind, exact intent digest
and txid, SHA-256 of raw bytes (not raw bytes), output script, sats, fee
and input outpoints. It never stores recovery words, keys, signed raw
transactions, or campaign data. The file is inaccessible to both services.
Only then can the five-minute root-issued volatile approval be published.
The journal still makes a permanent per-txid attempt record before send.

After the payment is observed in the browser and has confirmed, revoke the
write permit and stop the private writer. Do not remove or edit any
journal record, even after a timeout. The independent root reconciliation
helper **read-only** mode checks matching permanent proof/attempt, exact
confirmed raw digest from Core's active block, confirmed unspent intended
output, consumed inputs, and stable validated tip. No broadcast method.
If exact confirmation is not available (pending, offline, spent, uncertain,
mismatching or reorg), stop and preserve evidence. No automatic retry.

Only after that read-only checkpoint passes, the separate explicitly named
retirement mode reruns the complete proof, durably archives confirmation,
then retires the transient approval and global unresolved lock. It retains
both the permanent root authorization and confirmation evidence and all
per-txid journal records. It does not arm or start anything. A crash,
failed proof, existing confirmation archive or permission mismatch stops
for owner investigation. A subsequent distinct release may require
re-arming the private writer. The durable proof and journal are private
operational evidence, not a campaign database. Do not share their contents.

## Rollback

Before activation, no service, proxy or DNS was modified. If staging alone
needs rollback, first verify exact immutable staged bytes and prove no
private units, state, permits or credential directories were created.
Remove only the new untouched stage tree (or archive it root-only for
review); leave V1/V2, Core, Retail and Professional unchanged.

After activation, revoke both root permits, stop only the private web
gateway and writer, confirm no remaining socket/listener, preserve all
journal and root confirmation evidence, and disable/remove only the new
verified nginx vhost file (syntax-check then reload if it was activated).
Do not remove existing certificates, DNS, prior services, Bitcoin Core
credentials or old pilot records. Recheck existing product status,
validated Core, retired routes, baseline resource use. Never undo an
already broadcast Bitcoin transaction or suggest retrying an uncertain
one. Activation/rollback commands require review of the actual host's
existing DNS, TLS and service layout; none were run in preparing this
package.

## Private read-only HTTPS activation helper

The separately checksum-pinned `tools/activate-owner-web-reader.py` performs
the owner-approved reader increment only. It verifies every staged file and
the isolated runtime against the original manifest, checks existing product
health, exact DNS and a free namespace, creates only the new dedicated
HTTP ACME vhost, tests its challenge path, and obtains a separate Certbot
webroot certificate without changing any existing certificate or renewal
timer. It creates a locked reader account (not the writer account), root
control and digest-only owner credential, verifies/starts the reviewed
reader unit, and then installs the exact restricted HTTPS proxy. It tests
actual TLS hostname and certificate verification, unauthenticated and
incorrect-token denial, authenticated read-only capabilities, origin
denial, signing-asset and submit-route denial, and neighboring products.
No writer unit, writer permit, real address or spend. The owner password
is displayed only after successful checks: never paste or screenshot it
into chat, never use it as a wallet seed. It is not stored in plaintext
on the server. Authenticated probe credentials are passed via process
stdin, not arguments or environment.

On failure the helper revokes the reader permit, stops/removes only the
new reader, and rolls the new vhost back to challenge-only if a dedicated
certificate was issued; otherwise removes the new vhost. It retains any
certificate for renewal/review, never touches the old certificates, and
does not attempt to retry or delete pre-existing accounts or host config.
An unsuccessful activation with retained certificate requires inspection
before any retry. All live host/TLS checks are owner-executed, not claimed
from local synthetic unit tests.

## Password-free temporary owner pilot

Owner requested no additional browser password. The new
`activate-owner-web-pilot.py` uses the existing SSH client's public IPv4
as the temporary allowed original TCP peer at the dedicated HTTPS vhost.
This is a short private test, not a production identity mechanism; shared
or changing egress IPs are a limitation. The randomly generated internal
loopback gateway credential remains root-only (digest passed to the
gateway, private nginx include supplies the header); it is never shown
to the owner, put in browser cookies, URLs, or logs. The original peer
guard does not trust X-Forwarded-For or rewritten remote addresses.
During installation the vhost first permits localhost only, verifies
the actual HTTPS read-only page, then qualifies the role-separated writer
and exact payment-mode page using the same edge before switching to
the SSH peer and demonstrating localhost/forged-header denial. No public
navigation, no automatic transaction authorization, no actual spend.
The owner must still approve the exact signed transaction locally;
the pilot may not be opened publicly or shared with other donors.
On failure, stop/revoke only the new units/permits and retain issued
certificate and any private writer evidence. No prior service changes.
