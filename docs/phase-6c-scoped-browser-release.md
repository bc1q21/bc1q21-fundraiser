# Phase 6C — verified-output browser release trial

Scope: Phase 6C owner approval covers development and isolated testing.
No authority to merge, deploy, enable mainnet signing, use real funds,
change VPS/Start9 configuration, add capacity, change service fees, or
publish a new mainnet route. Retail and Professional remain unchanged.
This is a continuation of Phase 6B; it does not approve a production
policy that could miss deposits.

## Local browser workflow

Only a connected regtest relay with explicit test-fixture configuration
and an injected separate testReleaseDiscovery adapter enables the new
release-window mode. No new provider is connected by the relay itself;
the connected test supplies two local Esplora-shaped fixtures and actual
disposable Bitcoin Core. Normal connected and manual/offline release
continue to require complete snapshots. Initial funding and receipt
verification continue on the existing complete snapshot path. A static
page has no connected or scoped-mode marker.

The original private package or original words/date/address are validated
locally, and only the public contract address is sent for a release
window. The user sees a prominent coverage warning even before review.
After review, show the **eligible batch gross, mining fee and net receipt**,
reported confirmed and pending output counts, number individually verified,
number reported but not verified, and verified outputs deferred. Pending
reported amounts are not displayed as spendable or as a verified balance;
the reviewed immature-coinbase amount is separately named. Display the
exact receiving address and input details in the review; do not call these
figures the fundraiser's full balance. The existing local signature
verification and fee/transaction constraints are unchanged.

Require two independent user acknowledgements, one for transaction terms
and one for incomplete coverage. Clear both on a change in destination,
fee, snapshot or review; re-query before local signing and require a
matching scope, tip, selected inputs and approved review. A failed
refresh or changed review invalidates the old approval. An explorer
outage/disagreement is an error, not a reported zero. A zero verified
result remains uncertain, cannot be signed and prompts the user to keep
the original recovery package and recheck. The interface explicitly
distinguishes mempool acceptance from confirmation: after broadcasting,
verify receipt and complete/clear the current session, reload the private
backup and review any additional batch. There is no automatic release,
auto-broadcast, repeated fee or automatic provider retry.

Private words, key derivation, transaction construction and signing stay
in the browser. After signing, release references to recovery data, clear
private form values, disable reuse of the review, retain only the public
signed transaction until export/finish, then clear the review/controls,
revoke object URLs, abort pending requests and clear session references.
Do not claim forensic erasure of browser/OS memory, user downloads or
blockchain data. Independent recovery remains available and separate.
Keep the current private backup indefinitely.

## Isolated transport and capacity

- Explicit fixture-only /api/release-window, unavailable by default.
  POST same-origin, exact address-only schema, 512-byte request body,
  18 MB maximum serialized response and client response cap. The
  existing one-active-request and connection limit, no-store headers,
  refusal of redirects, finite timeouts and origin/host checks remain.
  Reject provisional results on normal snapshot path, including false
  complete labels; both browser and engine enforce scope/network gates.
- Use existing 6B verification budgets and conservative 25-input default;
  the connected lifecycle sets a two-input test window so repeat claims
  can be exercised. No arbitrary RPC/URL, user-supplied index provider,
  secrets/campaign data, external browser request or production service.
  No changes to cryptography or third-party libraries.
- The existing test relay has no production exposure. The explicit
  experimental scope marker is not an authentication mechanism; production
  access/rate limits, global capacity, timeout/cancellation semantics,
  independent enumeration, provider privacy/terms and accountability
  require a separate production design and signoff.

## Acceptance evidence

Run the entire existing CI suite, including pinned JS dependencies,
synthetic unit tests and actual browser/Bitcoin Core tests. Add fixture-only
relay schema, origin, opt-in, scope/network and client rejection tests;
verify the offline/static and ordinary connected flows remain unchanged.
The separate connected browser lifecycle exercises a narrow 390px
viewport, a locked contract, a rate-limit outage, explorer disagreement,
pending deposit excluded, limited batch, exact approval and changed
review rejection, no signing without both approvals, explicit preflight
and broadcast, independently confirmed recipient amount, zero reported
window despite a 30,000 sat on-chain deposit, recovered final deposit and
cleanup between each claim. Three batches use 37,000, 27,000 and 30,000
test sats respectively; expected total 94,000 test sats, recipient
92,100, mining fees 1,900, no second setup fee. The orchestrator verifies
these values using an independent Core scan; no full scan on live nodes.
Network trace accepts only whitelisted public schemas, including the
scoped address-only operation solely in this explicit trial.

Before release: resolve production enumeration policy against the
approved specification's requirement to discover all current deposits.
Agreement between two indexes cannot independently prove exhaustion;
keep this warning and partial scope even if production later permits
verified batches. If full independent coverage is mandatory, identify
a trusted complete enumeration/independent recheck route; do not
misrepresent capacity, or silently substitute 25 for the user objective.
No production pilot, physical phone claim, independent security review or
deployment authorization is implied by successful automated regressions.
