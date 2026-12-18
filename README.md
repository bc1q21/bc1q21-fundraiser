# bc1q21 Fundraiser

**Development only — not ready for use with real funds.**

Fundraiser is intended to extend the retail bc1q21 Bitcoin-native, non-custodial time-lock model: one campaign-specific contract address, repeated contributions, one maturity date and beneficiary-initiated claims of all eligible unspent outputs.

## Product boundaries

- Generate recovery words, derive keys, construct and sign transactions in the user's browser.
- Generate a public PDF, PNG and copyable campaign text locally, including an optional photograph, story, funding QR and explorer tracking QR. The organizer distributes the materials independently.
- No campaign hosting, campaign database, accounts for contributors, or upload/retention of campaign content or private recovery information.
- Keep public materials separate from the private recovery package. Verify the recovery export before clearing session data within the application's control.
- Use a single creation fee; no additional bc1q21 fees on donations or claims. Bitcoin network fees still apply.
- Support subsequent claims of new deposits received after maturity; handle fee economics and large input sets transparently.
- Provide independently usable recovery instructions and test the recovery flow without bc1q21 services.

## Development and deployment

This is an independent repository. Retail and Professional remain separate. The initial reference for evaluating reusable retail code is [this retail commit](https://github.com/bc1q21/bc1q21/tree/e0dc9a47bb8aa08f079d913edc699078c11ab22e). It is a reference, not a validated Fundraiser implementation or a production deployment.

Work on development branches and submit pull requests against protected `main`. No production workflow, credentials, public site deployment or server integration may be enabled before separately approved launch preparation. The `production` environment requires the repository owner's approval and allows only `main`. Do not approve deployments on the owner's behalf.

Use regtest and independent security review before a controlled mainnet pilot. Browser privacy, multi-deposit recovery, failure handling and regression tests are mandatory before launch.

## License

Apache License 2.0, matching the retail and Professional projects. Retain required notices and attribution for reused components.
