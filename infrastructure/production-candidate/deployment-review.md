# Fundraiser deployment design — REVIEW ONLY, not executable

Phase 7D does not authorize live activation, credentials, service install,
Core/nginx restart or merge. Do not copy this document as any live config.

| Boundary | Proposed control | Verify before any change |
| --- | --- | --- |
| GitHub | Separate repo, immutable commit, draft PR, owner production environment gate | Verify exact commit, protection, deployment policy, no shared deploy keys |
| Process | Dedicated user/group, read-only /opt/bc1q21-fundraiser, single Node process | Verify account/path, reviewed exact Node 24 LTS binary and digest, no shared writable checkout |
| Network | Loopback 127.0.0.1:18767 tentative; fixed 127.0.0.1:8332 Core; outbound approved HTTPS indexes only | Confirm available port, bind and TLS, no external RPC/backends; DNS/egress review |
| Edge | Exact /fundraiser/ namespace, canonical HTTPS host, precise static/API allowlist, strict CSP/SRI, no directory listings | Reconcile existing routes and header inheritance; bounded requests/responses, no proxy cache, route access log off, avoid body temp files and sensitive error reporting |
| Admission | Shared single slot, no queue, explicit retry; read/write quota, four approvals/90s | Verify safe host load and abuse limits, no process fan-out |
| RPC | Distinct restricted reader and submitter, per-user rpcauth and rpcwhitelist | Reconcile all current RPC users incl cookie/admin before approved restart; actual role denial and version |
| Secrets | Two root-controlled 0400 credential sources with systemd LoadCredential; no env/CLI/browser secrets | Verify service only reads own credentials; no log/config leakage |
| Interlock | StateDirectory mode 0700, exclusive empty marker and fsync, exact successful send clears, emergency switch separate | Actual filesystem verification, no auto-reset; crash/stop/operator procedure |
| Resources | MemoryHigh=192M, MemoryMax=256M, CPUQuota=25%, CPUWeight=25, TasksMax=32, LimitNOFILE=128; Node old heap 128 MiB | Check effective cgroups, RSS/CPU and shared Core/nginx pressure, adjust or halt |
| Sandbox | NoNewPrivileges, ProtectSystem=strict, ProtectHome, PrivateTmp, PrivateDevices, ProtectKernelTunables, ProtectControlGroups, RestrictSUIDSGID, empty CapabilityBoundingSet, UMask=0077; dedicated state only writable; Restart=no | Actual unit/security review; no privilege escalation or operations on existing services |
| Data | No persistent customer data, no telemetry/request logs; ephemeral digest approvals and empty safety bit | Inspect actual proxy buffering/error log and service traffic, private backups remain with user |
| Rollback | Stop Fundraiser and disable only its route; restore pre-change nginx with test before reload; protect original configs | Verify backups incl permissions/checksums, existing app and node health; Core rollback restart requires separate approval |

## Reconciled 19 December baseline (read-only)

See [Phase 7E evidence](../../docs/phase-7e-reconciliation-and-poster.md).
Retail /app/ and Professional's own public HTTPS origin /index.html both
returned 200. Professional public access was separately owner-approved;
the December 14 protected status is historical. Preserve actual product
access policies and all operator/deployment authentication. A single GET
does not prove all assets or effective security settings. Node unavailable
on checked PATH; separate reviewed runtime qualification/install needed.
No new node/capacity currently indicated, no stress test or change made.

## Credential reconciliation

Proposed production names: bc1q21fundraiser (reader) and
bc1q21fundraiser-submit (writer). Reader whitelist:
getblockchaininfo,getchainstates,validateaddress,getblockhash,
getrawtransaction,decoderawtransaction,gettxout. Writer:
getblockchaininfo,getchainstates,decoderawtransaction,testmempoolaccept,
sendrawtransaction. No wallet, scan, stop, logging, generic RPC proxy or
admin methods. Core 29 default whitelist behavior changes when a
whitelist is added unless explicitly set. Reconcile command line,
included config, existing users and defaults locally before actual
change. Preserve authorized existing access without expanding existing
permissions; do NOT blindly set default=0 or add wildcards. Do not
print passwords, rpcauth hashes, cookie, environment file or raw logs.
Owner inventory found no existing whitelist or explicit default, no
detected includes/scoped auth/CLI override, and no role collision. A
candidate default=0 after exact reconfirmation would preserve preexisting
non-whitelisted users and restrict the two explicitly whitelisted new
roles; not an installation instruction. Confirm actual daemon version,
effective config and existing callers, verify both new roles and existing
access after a separately approved restart. If a change requires new
existing-product access policy, pause for
owner approval. Core restart has shared-service impact.

## Staged validation plan

1. Read-only inventory and health: installed software, service/port,
   whitelist policy, resource baseline. No secrets in output.
2. Isolated test/profile real disposable Core regtest and mounted nginx;
   verify privacy, capabilities, resource and abuse bounds. No mainnet
   write or actual VPS stress.
3. Separate owner approval for exact VPS stage and any Core change.
   Capture Retail/Professional/Core/nginx health before change; review
   backup, rollback and tested config. No exposure or restart without
   explicit approval.
4. Verify cgroups, listener, RPC denial, health, log/metadata handling.
   Measure a bounded, approved read-only fixture on shared host; stop
   immediately on latency/errors/CPU/swap/I/O degradation. Quantitative
   abort thresholds depend on actual baseline. No broad stress test.
5. Independent security review and owner-confirmed physical testing
   before separately approved small mainnet pilot (amount, destination,
   exact commit, stop/rollback). Separate final deployment approval.

Submission response is not chain confirmation; common index omission is
possible. Preserve verified-known amount and independent recovery.
After ambiguous send, marker may only be removed by operator after
independent reconciliation and service stop; no public reset.
