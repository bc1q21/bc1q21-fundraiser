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

## bc1q21 operating agreement — KISS (KEEP IT SIMPLE, STUPID)

Owner-approved development standard, 2026-12-23. Applies to Retail, Professional and Fundraiser.

- **Read before acting.** At the start of every task or resumed session, read this file, the active product's current code and approved decision/handoff records. Identify the repository, branch, requested outcome and established precedent. Do not rely on conversation memory alone.
- **Owner sets direction.** Treat approved UX, functionality and scope as the acceptance baseline. Reuse the smallest proven approach from Retail or Professional where appropriate, after checking its actual behavior and compatibility. No speculative redesign, unrelated work, new stages, prompts, passwords or approval screens.
- **KISS.** Choose the shortest technically sound route. Reuse existing components; avoid unnecessary infrastructure, duplicate reviews, repeated questions, repeated tests and manual work. Ask only when a material decision is missing.
- **Challenge before changing.** If a requirement conflicts with correctness, an essential safeguard or a repository rule, explain the specific issue and smallest alternative to the owner before deviating. Never silently substitute a different requirement. Keep necessary safeguards in the background where feasible; do not weaken transaction verification or security.
- **Respect product boundaries.** A change to one product is not authorization to modify another, alter production or deploy. Keep public repository contents free of credentials, secrets, private customer data and real test-wallet material. Follow existing branch protection, security and deployment approval requirements.
- **Verify the experience.** Check the existing Retail/Professional precedent before implementing an analogous flow. Test the requested behavior with appropriate regression and relevant browser/isolated-node tests. Distinguish simulated tests, deployed tests and owner acceptance. Do not ask the owner to repeat accepted steps without a specific reason.
- **Prevent repeat defects.** Read relevant prior decisions, make previously resolved issues explicit regression requirements, and test them before presenting the result. If an error recurs, record its cause, correction and regression evidence; do not merely apologize or create another parallel process.
- **Report and stop.** State what changed, what passed, what remains unverified and any deviation. Stop when the requested outcome is achieved; preserve a concise, public-safe handoff for the next session. No unrequested deployment or real Bitcoin movement.

### Established product decisions — do not regress

1. **Mempool, not block confirmation, for customer progression.** In flows designed for mempool acceptance, verify the exact transaction, expected value, destination and node policy; once accepted, advance without waiting for a block. Clearly label pending versus confirmed. Keep consensus-dependent claim maturity and genuinely required network checks intact. Handle rejection, replacement, uncertainty and duplicate submission safely.
2. **Payment status.** Follow the established Retail waiting experience: visible status, spinner, immediate check and automatic 30-second polling where applicable. Provide actionable errors and identify invalid fields.
3. **Preserve approved customer flow.** Do not add transaction-specific manual authorizations, passwords, shell commands, extra screens or confirmation gates to an approved browser-only customer flow merely because it moves from simulation to an owner pilot or production. Separate owner/deployment authorization from ordinary customer interaction. Pilot access and spend policies require explicit approval; an unlinked URL is not access control.
4. **Use proven layouts and navigation.** Match approved button sizes, layout, branding and Back/Finish destination. Preserve accepted exports and workflows.
5. **Do not conflate products.** Fundraiser claims must account for multiple deposits at one contract; do not assume single-input Retail code handles this. Never weaken self-custody, key privacy, time locks or exact signing.

Public-safe lessons learned: the approved Fundraiser journey was restored after a pilot introduced block-confirmation waiting and a manual authorization panel that were not part of the accepted customer journey. Preserve these as regression cases. Existing deployment and security controls remain in force.
