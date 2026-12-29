# Proposed Fundraiser process policy (not an installable/live unit)

Owner must approve the final activation separately. The repository contains
a mounted regtest rehearsal factory used by CI, not a production startup
command. The current VPS is shared with Retail/Professional. Do not install
this file, edit existing nginx or bitcoin.conf, restart Core, or trigger
production deployment for this rehearsal.

Proposed next-stage unit: dedicated unprivileged service account and
read-only commit-pinned checkout under /opt/bc1q21-fundraiser; loopback
listener on an unused verified port; never reuse Retail or Professional
user, service, deployment credential, writable directory or RPC password.

Proposed systemd properties for operator review:
- User=bc1q21-fundraiser, Group=bc1q21-fundraiser
- NoNewPrivileges=yes, ProtectSystem=strict, ProtectHome=yes, PrivateTmp=yes,
  PrivateDevices=yes, ProtectKernelTunables=yes, ProtectControlGroups=yes,
  RestrictSUIDSGID=yes, CapabilityBoundingSet=, UMask=0077
- MemoryHigh=192M, MemoryMax=256M, CPUQuota=25%, CPUWeight=25,
  TasksMax=32, LimitNOFILE=128 (initial conservative trial; not measured)
- Node 24 LTS exact reviewed runtime, --max-old-space-size=128;
  limit restart loop (Restart=no pending transport-fault investigation)
- LoadCredential=core-rpc:/etc/bc1q21-fundraiser/core-rpc (root controlled,
  dedicated least-privileged credential, not environment or command line)
- Root-controlled stop marker in an existing dedicated directory; stop
  service independently. No public reset, admin endpoints or auto-retries.
- Restrict listener/egress at host; fixed loopback Core and approved public
  HTTPS APIs only; no unreviewed resource sharing or deployment automation.
- No application request or credential logs; no access logs for this route,
  no reverse proxy request-body logging, no writes to customer storage.

CPU/memory caps limit Fundraiser itself, **not** Core's CPU, disk or IPC work.
The measured budgets, one active slot, Core-side method allowlist and
tested fail-closed admission are therefore also required. No shared-host
guarantee without separately supervised load measurements. Process-level
caps need verification against actual cgroup enforcement before launch.

Core configuration design: add a new rpcauth entry for the dedicated user
with exact method whitelist; NEVER reuse production cookie or modify the
existing Retail/Professional RPC credentials. Existing unaffiliated RPC
access can be disabled by Core's default whitelist behavior; reconcile
rpcwhitelistdefault and all existing users before any approved restart.
Regtest-only sandbox uses explicit rpcwhitelistdefault=0 so the test oracle
cookie continues to work; this is not a recommendation to weaken production
settings. Mainnet transport currently explicitly denies all submission and
preflight methods. No mainnet service interface or browser activation.
