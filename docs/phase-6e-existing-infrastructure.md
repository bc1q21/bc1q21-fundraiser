# Phase 6E — protect existing infrastructure; operating decision gate

## Scope

Owner approved Phase 6E development and feasibility assessment on 19
December 2026. No merge, deployment, production configuration/route
change, live full-set scan, real-money transaction, new node, purchase
or exposure/use of a personal Start9 service. The separate Retail and
Professional deployments are not part of this change. The approved
Product Specification v1.1 still requires discovery of all contract
UTXOs and no hosted campaign records. Do not relabel provider agreement
as independently exhaustive discovery.

## Recommended no-new-capacity configuration (proposal, not approval)

1. Fast ordinary queries: two independent public Esplora-compatible
   index views, both checked against the existing synchronized pruned
   Core node. Query all reported outpoints/statistics, reconcile before
   and after, verify each eligible selected outpoint and raw parent,
   preflight the locally signed transaction against Core. Initial
   funding and normal complete snapshot gates must not be relaxed
   without a separate approved policy and implementation. The existing
   browser test uses the explicit incomplete-coverage gate.
2. Keep full-chainstate enumeration private and operator-only, or
   perform independent recovery on a separately validated user-controlled
   node. No public request may trigger `scantxoutset start`, a
   whole-mempool enumeration, a wallet import or a persistent address
   registry on the shared VPS. The existing regtest scan-first trial
   proved correct confirmed enumeration with an omitted deposit, not
   acceptable mainnet resource use. The existing Start9 Electrs is a
   possible read-only *validation* resource if separately authorized;
   do not connect it to public hosting, expose new ports, or make
   availability of a personal server a product dependency.
3. The two-index result can miss deposits if both sources omit them.
   It is a practical candidate for returning known verified spendable
   inputs, not a proof that there are no more. Incomplete, disagreement,
   outage, stale, rate-limited or zero-result cases must never be shown
   as definitive exhaustion. Preserve the backup/retry/independent
   recovery path. The owner must choose whether this explicitly
   provisional production behavior is acceptable against v1.1, or
   require independently complete confirmed enumeration for normal
   operation. If the latter, the present evidence cannot support launch
   on the existing VPS alone. No silent product-policy change.

Bitcoin Core scans confirmed chainstate (not merely an explorer's
reported set); a scan is not a constant-cost point lookup and pruning
does not eliminate the chainstate scan. Electrs ordinarily requires
unpruned history, so it is not a trivial add-on to our pruned VPS.
Even a safe read-only baseline cannot establish live scan performance
or supply a public service-level commitment. No full-set scan,
`gettxoutsetinfo`, reindex, second chain download or stress test on
the shared VPS in this phase.

References:
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/scantxoutset/
- https://bitcoincore.org/en/doc/29.0.0/rpc/blockchain/getchainstates/
- https://github.com/romanz/electrs/blob/master/doc/config.md
- https://mempool.space/docs/api/rest (rate limits apply)
- https://github.com/Blockstream/esplora/blob/master/API.md

## Capacity assessment — owner terminal observation received

Previous read-only inventory: 2 vCPU, 7.8 GiB RAM, 99 GiB free disk;
mainnet pruned, synchronized, no optional indexes. The exact capacity,
health, memory pressure, swap and I/O conditions may change. Requested
a small read-only inventory and six vmstat samples from the owner,
using existing `dale` access and sudo only to invoke Core as bitcoin.
Check that nginx and bc1q21 are active, node is mainnet/fully validated,
headers match blocks, no active scan, free memory and disk comfortable,
no evident swap-in/out or I/O wait spike. First vmstat data row is
since boot; subsequent rows are one-second observations. Record actual
observations and uncertainties (not raw host logs, addresses, credentials
or wallet data) below. Even clean samples only establish a
snapshot of current headroom, not scan or public-load approval.
No credentials or new access are required.

Read-only terminal check (no changes, no scan start/abort):
```bash
sudo -v && python3 - <<'PY'
import json, subprocess

def core(*args):
    raw=subprocess.check_output(['sudo','-n','-u','bitcoin','bitcoin-cli','-datadir=/home/bitcoin/.bitcoin',*args],text=True,timeout=15).strip()
    if not raw and args==('scantxoutset','status'):
        return None # bitcoin-cli may render JSON null as empty stdout
    return json.loads(raw)

print('=== FUNDRAISER 6E READ-ONLY CAPACITY ===',flush=True)
for command in [['nproc'],['free','-h'],['df','-h','/opt/bc1q21'],['vmstat','1','6'],['systemctl','is-active','nginx','bc1q21.service']]:
    subprocess.run(command,check=False,timeout=15)
for label,method,fields in [('CORE','getblockchaininfo',['chain','blocks','headers','pruned','initialblockdownload','size_on_disk','pruneheight','mediantime']),('CHAINSTATES','getchainstates',['headers','chainstates']),('INDEXES','getindexinfo',None)]:
    result=core(method)
    if method=='getchainstates':
        print(label,{'headers':result['headers'],'states':[{'blocks':s['blocks'],'validated':s['validated']} for s in result['chainstates']]})
    else:
        print(label,{k:result[k] for k in fields} if fields else list(result))
print('SCAN STATUS (status only):',core('scantxoutset','status'))
print('=== END READ-ONLY CHECK ===')
PY
```


### Read-only observation — 19 December 2026

Owner supplied the requested terminal sample. The result is reassuring:
2 vCPU, approximately 7.8 GiB total RAM and 6.3 GiB available (including
reclaimable cache), 99 GiB free disk at 34% utilization, 29 MiB swap
allocated but no observed swap-in/out. The five one-second samples
following the since-boot row showed 96–98% CPU idle, zero I/O wait and
zero steal; no blocked processes. Both checked web/backend services
were active. Bitcoin Core was on mainnet, pruned, out of IBD, with
blocks and headers matching and one fully validated chainstate; no
optional indexes. No full-set scan, wallet query, change, or restart
was performed.

The original operator Python snippet failed JSON parsing on the last
status-only call after successfully obtaining every other measurement.
Bitcoin Core returns null for an idle scan, which bitcoin-cli may display
as empty stdout (corrected in the above command); the symptom is
consistent with no active scan but the original output did not explicitly
confirm idle status. Do not represent it as independently confirmed.
No rerun is necessary for this limited baseline. Check status explicitly
if a future separately approved scan is ever considered.

**Disposition:** baseline headroom appears favorable during the brief
sample; no evidence here justifies purchasing additional capacity.
Recommend continuing with the existing resources, controlled isolated
profiling and bounded lightweight per-output verification. Do not infer
safe production concurrency, scan duration, peak traffic capacity or
independent enumeration from this snapshot. The release coverage policy
still requires an explicit owner decision: either an honest provisional
verified-output mode with independent recovery, or independent complete
confirmed enumeration as a prerequisite to default release. No production
mainnet route or pilot is approved. The measured baseline and the tested
92-unit/isolated regression results are complete; the policy decision
remains open. Preserve Retail/Professional and personal Start9 isolation.

## Isolated shared admission experiment

The existing relay has per-instance one-active-request protection and
the 6B/6C trial bounds a release verification window to 25 outputs
(default), 12 + 25 external requests, 3 + 4*25 adapter-level Core
checks, plus relay's independent network check, 40 s elapsed budget,
and capped responses. Multiple instances of the service can otherwise
multiply load. A conservative trial shared gate, opt-in **regtest
fixtures only**, permits a single in-flight scoped lookup per shared
gate instance and at most two admitted lookup starts per rolling
60-second interval (including a review and refresh in principle).
No queue, no retry, counting admitted failures, no addresses or client
identifiers retained. Invalid schemas are rejected before admission.
Only the actual settlement of the operation releases the active slot;
client disconnect or elapsed quota period does not clear it. A stale
release callback cannot unlock another operation. HTTP 429 (busy) or
503 (failure) returns a generic response; no leak of addresses,
provider errors, campaign data or wallet material.

This is not a production policy or measured capacity recommendation.
The test limits are deliberately conservative. Two permitted starts
could consume up to 74 external requests and 208 Core calls including
relay checks in a rolling minute at current window limits. Actual
requests may be fewer; provider quotas and aggregate other service
traffic still matter. The test gate has no persistence, resets with
process restart, does not coordinate different processes or hosts, and
only covers the explicitly configured scoped test relay route. It does
not govern Retail/Professional or all future Fundraiser operations.
Do not enable mainnet mode or treat it as a complete public abuse
control. A hung adapter must continue occupying its slot until safely
settled; implement independently bounded RPC timeouts and validated
termination semantics before production. Existing normal regtest,
offline and mainnet-denial gates unchanged. No new route.

Tests cover wrong network, bad budget and clock, concurrent shared
relay admission, busy and rate-limit failure, failure counting, schema
rejection before quota spend, stale release, disconnect during active
verification and eventual recovery when actual work settles. Repeat
pinned-library, all unit, independent recovery, actual disposable
Bitcoin Core regtest and browser CI regressions without real funds.

## Before selecting launch configuration

- Measure the existing VPS read-only baseline. If core/service unhealthy
  or pressured, stop and investigate; no changes required by the check.
- For ordinary queries, establish safe limits based on controlled
  isolated profiling of all operations; obtain provider privacy/terms,
  rate limit and reliability confirmation. Existing successful public
  fixed-fixture probes are not load tests or guarantees. The deliberate
  one-active trial is not multi-process protection: a reviewed
  single-service process with cross-request aggregate admission and
  enforced CPU/memory/connection caps, no unbounded queue/logs, byte and
  RPC timeouts, no full scans, and explicit overload response is a
  candidate. Reserve headroom for Retail/Professional; add a fail-closed
  kill switch for Fundraiser only, owner-controlled. Separately validate
  read-only funding discovery, preflight/broadcast and receipt paths,
  multi-batch handling, retries and mobile behavior.
- If independently exhaustive enumeration is the mandatory default,
  validate an appropriate separate index or isolated scan resource
  before launch. Existing resources first; no cost or personal node
  connection without owner approval. If the owner accepts explicitly
  provisional claims as a distinct supported mode, document the
  limitation, show the known verified amount and deferred/pending
  inputs, and offer independent user-controlled recovery. No new
  mainnet functionality enabled before the owner's decision and review.
- No live release prior to independent review, physical device lifecycle,
  separately approved controlled pilot, explicit owner-only production
  deployment and final poster design approval.

## Owner decision, 2026-12-19

The owner accepted the explicitly provisional verified-output policy and approved Phase 6F development and controlled testing on existing infrastructure. See [Phase 6F](phase-6f-bounded-production-rehearsal.md). No authorization to deploy or enable mainnet.
