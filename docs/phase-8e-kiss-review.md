# Phase 8E — owner review and simpler Fundraiser preview

The initial isolated website preview successfully generated a simulated
fundraiser, verified private backup, signed synthetic funding, explicitly
submitted and verified the confirmed initial contribution/fee, and exported
the public poster. Owner approved the following UI improvements, not public
deployment or a new real Bitcoin transaction.

- Group displayed whole satoshi amounts (including editable inputs); strictly
  parse safe integers before engine calls. Machine-readable transaction files
  and advanced JSON diagnostics remain exact numeric JSON.
- Four simple steps, optional references and fee settings collapsed, plain
  recovery/check-payment language, exact amount and addresses prominently
  reviewed, technical data beneath optional disclosure panels. Existing
  backup verification, independent review, incomplete coverage acknowledgement,
  freshness, signing and release maturity checks remain in place.
- The synthetic browser's separate explicit confirmation click now performs
  the exact signed-transaction preflight immediately before one submission;
  failed preflight cannot submit. Failed or uncertain submission never
  auto-retries. Once acknowledged, check the initial funding once and allow
  only a confirmation recheck when unconfirmed. Manual and connected regtest
  test workflows retain the existing explicit preflight path.
- Payment summary includes initial contribution, setup fee, mining fee,
  change, total, and exact fundraiser address; release summary includes
  receiving address, net, verified amount, mining fee and zero additional
  bc1q21 fee. The fee is calculated at review from the selected rate;
  real-time mainnet fee estimation remains for live integration.
- Prefer approved poster design; for photo or dense text, measure compact
  layout while preserving image aspect ratio, complete text, QR quiet zones,
  exact branding, URLs and disclosure. PDF still embeds the exact preview
  as a single A4 page. Very dense text can print smaller; preview before
  funding and check a photo with long text in the owner's browser.
- Temporary checksum-pinned unprivileged launcher only. No website password,
  permanent runtime/service, nginx, Core, real RPC, public URL or changes
  to either existing product. No private owner data or prior live pilot details.

Impact: only Fundraiser browser, public-poster layout, preview manifest and
fixture browser tests; real signing, transaction engine, reader/writer
roles, existing private pilot, backend submission controls and other
products unchanged. SRI recalculated for changed scripts/styles.
Local full JS regression: 159 passed. Browser CI covers actual visual
photo preview, one-page PDF, approval and exact one-preflight/one-submit
sequence, maturity and QR/cleanup regression. Full CI and owner's visual
acceptance are still required before any real browser deployment.
