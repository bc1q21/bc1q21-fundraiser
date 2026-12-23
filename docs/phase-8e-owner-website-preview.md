# Phase 8E — owner-only website preview

Phase 8D closed with owner approval after confirmed real mainnet release
reconciliation and receipt in the owner's wallet. Retain all original
funding/archive and release evidence; no transaction replay.

First increment: serve the unchanged Fundraiser browser application from
a temporary ordinary-user directory, using the existing mainnet-shaped
synthetic fixture, SSH loopback forwarding and no HTTP password. The new
launcher uses only a synthetic RPC and index fixture, simulates confirmation
after a successful simulated submission, and listens at 127.0.0.1:18765.
No real funds, public QR, live index query, network RPC approval, website
password, nginx changes, sudo, Core restart, service account or public
route. The browser is explicitly marked simulation-only. Use synthetic
data and a fresh simulated backup only. No live owner data in this repo.
Other local VPS processes can reach a loopback listener; it is not an
authentication boundary between local accounts. There are no live keys,
funds or privileges in this preview. Limit session to two hours or
terminate on disconnect; use a private temporary directory.

Impact: new isolated launcher and pinned preview file manifest only,
no changes to production, existing browser, relay, security guards or
previous installed private release. Focused tests cover the preview
listener/Host/origin/API isolation, simulated funding confirmation,
explicit preflight, disabled route and stop; existing rehearsal tests
cover the maturity and release path. Real release maturity is not
accelerated from the website preview. Full real browser workflow still
requires separately qualified owner-only mainnet integration and approval;
the completed live pilot does not by itself qualify a browser bridge.
