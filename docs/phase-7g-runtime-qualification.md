# Phase 7G — private runtime qualification (owner-operated)

Owner approved 7F closure and proceeding with Phase 7G. Prior full CI
success at 327f1c7ba4589246c4a4de9d26f61c15fd24a96a. Keep the third
repository on draft development; no production merge/deployment,
Bitcoin Core configuration change/restart, public route, service
activation, wallet, scan, broadcast or mainnet payment.

## Reviewed exact candidate

Node.js v24.24.0 LTS (December 9, 2026 security release), same major and
patch as the local JS test runtime, selected for the reported x86-64
Ubuntu host **subject to actual host verification**. Do not change global
PATH, upgrade the host or install npm/packages. The intended eventual
runtime is a verified single executable in the dedicated root-owned
Fundraiser runtime directory; no other services will reference it.

- Exact archive: node-v24.24.0-linux-x64.tar.xz
- Official archive URL: https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz
- Published SHA256: e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
- Official release page and signed checksum listing:
  https://nodejs.org/en/blog/release/v24.24.0
- Official archive manifest: https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.asc
- Authorized release key, verified against official Node release-keys list:
  5BE8A3F6C8A5C01D106C0AD820B1A390B168D356
  (Antoine du Hamel, listed release author).
  https://github.com/nodejs/release-keys/blob/main/README.md
- Candidate key file:
  https://github.com/nodejs/release-keys/blob/main/keys/5BE8A3F6C8A5C01D106C0AD820B1A390B168D356.asc

Published hash and authorized fingerprint were cross-checked against
official release records, not yet a cryptographic verification of the
artifact. Current release selection must be rechecked if time passes or
a newer security release supersedes it.

## Step 7G.1 — read-only preflight and temporary verify-only download

Owner runs two exact, checksum-verified helpers from the draft commit.
Do not use unpinned branch URLs, curl-to-shell, or an automatic installer.

1. tools/vps-runtime-preflight.py runs under sudo for limited sanitized
   host inventory: architecture, glibc/kernel, tools incl. GnuPG/gpgv,
   actual daemon version via getnetworkinfo, sync status, available
   memory/disk/cgroup controllers, existing service health, exact live
   Retail/Professional page HTTP status, fresh namespace/path/account
   and unit collisions. No configuration or credential dump, no new
   directory, no login/RPC credential changes. Refuse on failed checks.
   Health status is not full integrity proof. Account/path checks are
   observations, not an atomic reservation or proof of effective
   systemd enforcement. Repeat immediately before any install.
2. If preflight exits zero, tools/verify-node-runtime.py runs as Dale
   (never root) with low scheduling priority in /tmp. Download only the
   exact pinned public key, clearsigned SHASUMS manifest and signed-hash
   archive over HTTPS with fixed destinations, no redirects, bounded
   downloads, no proxy or inherited Node environment. Isolated GnuPG
   home; inspect one primary fingerprint and current expiry/revocation
   validity reported by GPG; dearmor without importing/starting an agent.
   gpgv with only pinned keyring checks clearsigned manifest; require
   exact one VALIDSIG signer and reject error/expiry/revocation status.
   gpgv alone treats keyring as trusted; does not independently establish
   release-key ownership or discover newly revoked keys, so rely on the
   independently reviewed full fingerprint and current official release
   key record as the trust anchor. Compare the authenticated manifest
   archive row against published SHA256 pin and hash downloaded bytes.
   Only after those checks, copy exact regular bin/node member (not
   extract arbitrary paths/symlinks), compute executable SHA256 and
   run --version as unprivileged user from the temporary directory.
   Verify unchanged binary hash after execution. No external release
   code is executed until signature/hash checks pass; no network use by
   the version command is intended, no hard sandbox claim. Temporary
   verification files removed on normal exit/failure. No persistent
   runtime, package manager, system account or service setup. Actual
   artifact signatures/digests and execution results still pending the
   owner-supplied VPS output; no claims based solely on published hash.

Six offline tests exercise version checks, symlink collision, exact
signer and bad status, manifest and key pins, regular-member extraction
and rejection of root invocation. Local public certificate inspection,
armor/dearmor succeeded without a GPG agent. Local synthetic key
generation could not run because this environment cannot start
gpg-agent; gpgv is unavailable locally, so genuine release-signature
verification is an explicit owner-side prerequisite, not a test pass.
No test of production config or performance implied.

## Step 7G.2 — isolated installation review (not yet authorized to execute)

Only after affirmative preflight and cryptographic/binary evidence,
review exact root-owned dedicated paths and immutable 7F stage commit
source manifest/closure. Pin the observed authenticated executable
SHA256; verify again from exact signed archive (do not use an unverified
binary from an owner-supplied hash alone). Build a narrowly scoped,
transactional installation with collision/ownership checks and atomic
file placement; dedicated service account without login, no global
Node/PATH/package changes, no systemd service install or enablement yet.
Document exact new paths, permissions, artifact verification, smoke
version and rollback steps. Obtain explicit owner approval before
the install. Confirm existing Retail/Professional and node health
before and after; no Core credentials/restart until a separate step.

Phase 7G remains open: pending actual owner inspection and runtime
verification; no live install or actual staging probe.

## Recorded follow-up — 19 December 2026

Owner-reported 7G.1 preflight and actual cryptographic runtime verification
passed; both qualification CI runs succeeded after unchanged rerun
of the initial failed push job. See
[7G.2 installation review](phase-7g2-private-runtime-installation.md)
for exact evidence, authenticated executable pin, scope, failure
handling and later stage closure manifest. Owner approved 7G.2
preparation only. No permanent installation authorized or performed.
