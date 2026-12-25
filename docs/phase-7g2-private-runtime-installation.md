# Phase 7G.2 — private runtime installation review (not execution approval)

The owner approved installation **preparation** on 2026-12-19. The actual
installation remains separately gated. No Core configuration, RPC role,
application release, stage unit, DNS, proxy, wallet or mainnet payment.
No purchase, new node, package manager, npm or global PATH change.

## Evidence carried forward

At exact qualification commit 5e8a3c70157f0fbd50627c7e02064c48cfc26c6d:
owner-supplied PowerShell/SSH VPS terminal output reported both helper
hashes OK, all preflight checks true, amd64, glibc 2.39, systemd 255,
Core RPC version 300000, synced mainnet, available memory 6406 MiB,
98 GiB free under /opt, 101159 MiB under /tmp. Retail and Professional
HTTP 200, nginx and Retail backend active. No global Node on checked
PATH or proposed identity/path/unit collisions. The unprivileged
release verification reported:

- Node v24.24.0 (official 2026-12-09 security release).
- Signing fingerprint: 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356
- Signed archive SHA256: e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
- Executable SHA256: 33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f

Both qualification CI runs now conclude success:
[PR run](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50554458027)
and [push run](https://github.com/bc1q21/bc1q21-fundraiser/actions/runs/50554454821)
after rerunning the failed push job unchanged. Initial push failed at
the existing offline UI PASS-marker assertion; cause not established;
same test passed in PR run and rerun. No assertion was removed and no
requirement waived. This is compatibility evidence, not a production
load test or independent security review.

## Exact proposed permanent changes

| Path or identity | Expected result |
| --- | --- |
| dedicated system group | bc1q21-fundraiser |
| dedicated system user | bc1q21-fundraiser; locked password, no login shell, home /nonexistent not created, only its own primary group |
| /opt/bc1q21-fundraiser | root:bc1q21-fundraiser 0750 |
| /opt/bc1q21-fundraiser/runtime | root:bc1q21-fundraiser 0750 |
| /opt/bc1q21-fundraiser/runtime/bin | root:bc1q21-fundraiser 0750 |
| /opt/bc1q21-fundraiser/runtime/bin/node | root:bc1q21-fundraiser 0550; exact previously qualified digest |

System account tools make their normal local account database changes;
this is a real VPS change, not a read-only check. No login privileges,
sudo grant, group membership beyond its own group, package manager,
global PATH change, runtime package directory, app code, /etc
Fundraiser directory, /var/lib Fundraiser directory, or systemd unit.
No restart/reload is requested. No Node execution as root. Restricted
account version command is not a long-running service.

## Prepared execution procedure — wait for explicit owner approval

Use only an exact commit-pinned HTTPS download of three reviewed Python
helpers (preflight, verifier, installer). Compare SHA256 of every
download to independently supplied review values. Use one private mktemp
directory owned by Dale (0700), with cleanup on normal exit. No
curl-to-shell. Run the preflight as root with Python isolated mode
(`sudo /usr/bin/python3 -I -B`); no user Python import paths. Run verifier
as Dale with nice -n 10 and `--stage-binary "$d/verified-node"`, which
performs the same fresh signature/archive checks as 7G.1 and exports only
the previously authenticated binary to a new 0600 file, no overwrite.
Recheck current release status before installation if delayed or a new
security release supersedes it.

After success and only with explicit execution approval, invoke the
checksum-pinned installer with `sudo /usr/bin/python3 -I -B
"$d/install-private-runtime.py" --owner-approved-runtime-install-only
--binary "$d/verified-node"`. The helper checks SUDO_UID, private
handoff ownership/mode and required fixed system tool paths, resets
environment, and independently re-runs the exact pinned 7G.1 inventory
immediately before any write. Require original Core version, healthy
existing services and HTTP statuses, fresh namespace, no Node in
checked global PATH and sufficient headroom. A preflight failure makes
no installation changes.

Create the three directories exclusively as root-only (0700), copy
bounded regular single-link handoff using O_NOFOLLOW/O_NONBLOCK to a
new pending file, hash the copied bytes, and fsync before account
creation. The supplied user's file is not trusted merely because it
exists; the executable digest must match the qualified binary pin.
Create dedicated system group/user with fixed system tools, no home
or supplementary groups, locked password, nologin. Verify identity
and exact memberships without printing shadow data. Make the
verified executable 0550 root:dedicated group, publish by no-replace
hard link then remove temporary name, set directories 0750, verify
exact tree/modes/owners/digest, and run --version under the restricted
account with a clean environment. Verify identity and digest again;
check existing Core sync, version, nginx/Retail active, both HTTPS
pages 200, unchanged global Node absence and stage unit absent.
Only then report success. No actual application is run.

## Failure and rollback

Installer fails closed. On exceptions or Ctrl-C inside the transaction,
unlink only file paths created in its own fresh root-controlled
namespace, remove newly created empty directories in reverse order,
and remove only its successfully created user/group upon matching
numeric identities. No recursive removal and no forced userdel.
Partial account-tool failures, new unexpected objects, or ambiguous
identity results require manual reconciliation, not a blind retry.
A process kill, host outage or concurrent root administration can
interrupt cleanup. This is a guarded transactional procedure, not a
database-level atomic rollback or a guarantee against other root
actions. Check post-failure service health; if health does not pass,
stop and investigate without restarting existing services.

If rollback is requested after success (before any later stage setup),
first review exact tree, digest, owner/group/UID, no consumers or
processes, no Fundraiser app, Core credential, config, var/lib or unit.
Only after separate owner authorization, remove the exact node file;
rmdir bin, runtime, then dedicated base (no recursive deletion).
Remove verified dedicated user without removing home (userdel);
if its matching empty group remains, remove only that group.
Re-run 7G.1 inventory and confirm existing products/Core healthy.
Stop on any unexpected path or identity. Never erase later stage
material with this rollback plan. No owner rollback requested now.

## Stage source manifest — review only, NOT installed in this step

At immutable 7F commit 327f1c7ba4589246c4a4de9d26f61c15fd24a96a,
the fixed runner's ten JS source files and single review-only unit
were inspected and compared against GitHub blob hashes. All ten
recursively reachable static relative imports resolve within this
set; remaining imports are built-in node modules. No package install
required for this runner, no inference of runtime network isolation.
The following SHA256 manifest records the candidate set for a
separately approved future source installation, not permission to run.

```
9c0d046f494004bc63a97c572e837edfffedf6c0fc80ef32ca284c7ead1318e4  tools/run-fixed-mainnet-stage.mjs
e36e62cb3285933f2c84e1b6de6a56e21afdbffc2cf969b9d3e8c1b3b4773cbc  server/fixed-stage-probe.mjs
a288fe38f99b06241f5089e6f813961213c2176025951df107be4b7142872b56  tools/public-mainnet-fixture.mjs
d18398ee14ab1853d5a0278f6f5918cbe6c38d03751f70cb573871ef07338bfb  server/restricted-core-rpc.mjs
86e9a6195636da948b2f14e5c628bf57197fa6693ccbb045c213ea51522a3fcb  server/regtest-rpc.mjs
e4292854135bb5f0d08101f3461e2a9f464683d4e40c68d8ffa0371144f68dad  server/mainnet-readonly-candidate.mjs
31e914b8105cfde731e6584cbef3cbbf364528a6ed11e82da43264eea5a5da31  server/public-request.mjs
da58b5250655b377df2bdc5557fbff388a5640f2c27e8fe4b2619b50b653e031  server/corroborated-discovery.mjs
80e3482f0186962068337adb99c89ff3bffe69385ae6d6142879bf2727dd6f0a  server/indexed-discovery.mjs
d98a89c86543e266f960861b75289a2f98e046055f404b67da7aaa74d9a66696  server/mempool-index.mjs
3a65a1539d3d6f11acbda8136fef80cad1dd832f9c3f3e81cad758f3d78e7e7d  infrastructure/production-candidate/bc1q21-fundraiser-stage.service.review
```

## Verification limitations / gate

Offline synthetic tests exercise preflight, key/manifest/archive and
private handoff checks, verified copy (wrong digest/ownership/mode/
symlink/hard link/FIFO/refuse overwrite), no approval guard, mocked
account and version checks, normal and failure cleanup, existing path
preservation, ambiguous account-stop behavior. No actual privileged
account commands or runtime installation were executed in development
or CI. The new code paths require owner-side validation and separate
approval. Do not treat successful synthetic tests as proof of actual
VPS account-tool behavior. New CI gate must conclude before installation.

## First VPS attempt — safe stop and narrow host compatibility correction

Owner reported all three original helper hashes, standard preflight,
fresh release signature/archive/executable verification and private
handoff passed. The installer stopped before PRE_INSTALL_BASELINE_PASS.
Owner's follow-up read-only diagnostic confirmed every fixed OS utility
passed; normal Bitcoin CLI resolves to /usr/local/bin/bitcoin-cli,
restricted PATH cannot find it, and the restricted read-only Core call
failed. Dedicated /opt path, user and group all remain absent. No
persistent runtime installation or account change occurred.

Correction: keep the original stripped PATH exactly as reviewed and use
only the observed absolute /usr/local/bin/bitcoin-cli through fixed
/usr/sbin/runuser as bitcoin for getnetworkinfo/getblockchaininfo.
Before either call, require an executable regular root-owned file (no
symlink), no group/other write bits, and safe root-owned non-writable
ancestors. No alternate executable search or config/credential change.
Require core_cli_safe in both pre- and post-install health checks. A
failed baseline prints its existing sanitized inventory, and guard
failures report fixed labels rather than raw errors. This preserves the
fail-closed policy and makes any further stop diagnosable.

Updated preflight SHA256:
ad2cad6a498b9801e01bca4abaea51800f2b89e91f16a88c3a8f2803cf9031b3.
Updated installer SHA256:
054b1edce0e2b826bd9eead6ac3fa89b72786da3eaca5ddad694c129255e28a5.
Verifier remains unchanged:
d2bb33107e1e7e63b02f9554488c7f44d2afe63bf7b421b10dea5fe047abed39.

New synthetic tests cover exact absolute invocation without a PATH
lookup, rejection of unsafe/absent CLI, rejection of non-read-only
methods, preserved restricted PATH and matching installer preflight pin.
124 JS and 23 Python tests passed locally. Exact ownership and
ancestral directory checks on the live CLI remain pending the corrected
owner preflight. Re-run full regression suites and obtain owner approval
of revised helper commit before retry. No actual installer execution or
persistent production changes from this correction.

## Formal closure of Phase 7G — 19 December 2026

Owner accepted the corrected installation result and formally approved
Phase 7G closure and progression to 7H. At exact corrected commit
31458434f6d8877b92708777b5ccdaa756698ebb both CI runs succeeded
(push 50556948967, PR 50556956629). Owner-provided VPS output confirms
all three helper hashes, core_cli_safe true, fresh baseline, verified
Node v24.24.0 with previously pinned signer/archive/binary digest,
PRE_INSTALL_BASELINE_PASS, PRIVATE_RUNTIME_INSTALLED,
RESTRICTED_ACCOUNT_PASS, RETAIL_PROFESSIONAL_CORE_POSTCHECK_PASS
and NO_APP_SERVICE_OR_CORE_CONFIGURATION_INSTALLED. Account and runtime
verification performed by the reviewed script. Permanent changes only
dedicated runtime and restricted service identity; no application,
systemd unit, Core credentials/config or public deployment. Health
checks are owner-reported, narrow observations, not full production
security or performance validation. 7G is closed; next separately
gated work is [private stage source preparation](phase-7h-private-stage-release.md).
