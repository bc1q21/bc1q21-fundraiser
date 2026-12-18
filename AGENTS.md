# Fundraiser development instructions

- Fundraiser is a separate retail-oriented bc1q21 repository. Do not alter Retail, Professional, marketing navigation, production routing, or servers as part of Fundraiser changes without separate approval.
- Before starting implementation, review the approved product specification (Version 1.1 or its approved successor), current code, and prior decisions; surface contradictions and resolve them with the owner.
- Do not copy production workflows, secrets, deployment keys or historical wallet material from other repositories. Reuse only reviewed source from a recorded retail commit, preserving applicable licenses and attribution.
- Work on a named branch, document an impact assessment, run applicable security/regression tests, and submit a pull request. Never bypass main-branch rules.
- All recovery-word generation, private-key derivation, contract construction, signing and campaign-material generation must occur locally in the browser. No campaign uploads, hosted campaign records, persistent private state, analytics or secret logging. Only necessary public blockchain queries and signed transactions may leave the browser. Verify recovery and public exports before session cleanup.
- Keep recovery packages separate from public exports. Never use real recovery words, private keys, campaign personal information or production credentials in committed code, tests, logs, examples or screenshots.
- Test all spending and recovery behavior using synthetic fixtures and regtest before any separately approved limited-value mainnet pilot. Do not assume an existing retail single-input release flow handles multiple outputs.
- Production is explicitly disabled during development. Only the owner can approve a release/deployment. Do not trigger or approve a production job, add production credentials or enable a live site on the owner's behalf.
- Product decisions, test evidence, security review, and known limitations must be recorded before launch.
