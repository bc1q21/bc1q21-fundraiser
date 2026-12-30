# bc1q21 Fundraiser

**Public Fundraiser application:** [fundraiser.bc1q21.com](https://fundraiser.bc1q21.com/web/index.html)

bc1q21 Fundraiser is a Bitcoin-native, non-custodial time-locking tool for creating a fundraiser with one campaign-specific Bitcoin contract address, repeated contributions, one maturity date, and beneficiary-initiated claims of eligible Bitcoin after maturity. The organizer creates and distributes the fundraising materials; bc1q21 does not host or manage individual fundraising campaigns.

## Public service versus repository status

The public web application is operated separately through an owner-authorized release process. This repository's default `main` branch contains the original development foundation, not the complete deployed application. Development branches, draft pull requests, and local source checkouts are not automatically approved production releases. **Do not use unapproved development builds or test fixtures with real funds.**

The [public release design and operational limits](https://github.com/bc1q21/bc1q21-fundraiser/blob/4f6bab51152969ab37a03876a3d21ecad127a138/docs/public-fundraiser-release.md) describe the public-mode candidate and its qualification requirements. They are not an independent security certification or a guarantee of availability or outcome. The public application displays its own liability disclaimer and risk disclosures before use.

## Product boundaries

- Generate recovery words, derive keys, construct and sign transactions in the user's browser.
- Generate a public PDF and PNG locally, including optional photographs, story, funding QR and explorer tracking QR. The organizer distributes the materials independently.
- No campaign hosting, campaign database, accounts for contributors, or upload/retention of campaign content or private recovery information.
- Keep public materials separate from private recovery information. Verify the necessary recovery information before clearing session data within the application's control.
- Use a single creation fee; no additional bc1q21 fees on donations or claims. Bitcoin network fees still apply.
- Support subsequent claims of new deposits received after maturity; handle fee economics and large input sets transparently.
- Provide independently usable recovery instructions and test the recovery flow without bc1q21 services.

Maturity makes funds eligible for a claim; it does not automatically pay the beneficiary. Organizers are responsible for the accuracy of campaign information and for securely providing the recovery information to the intended beneficiary. Donors should independently verify the cause and custody arrangements. bc1q21 does not verify, endorse or guarantee individual fundraisers.

## Development and deployment

This is an independent repository. Retail and Professional remain separate. The initial reference for evaluating reusable retail code is [this retail commit](https://github.com/bc1q21/bc1q21/tree/e0dc9a47bb8aa08f079d913edc699078c11ab22e). It is a reference, not a validated Fundraiser implementation or a production deployment.

Work on named development branches and submit pull requests against protected branches. No new production workflow, credentials, public site deployment or server integration may be enabled without separately approved launch preparation. The `production` environment requires the repository owner's approval and allows only `main`. Do not approve deployments on the owner's behalf.

Use regtest and independent security review before a controlled mainnet pilot or promotion of new code. Browser privacy, multi-deposit recovery, failure handling and regression tests remain mandatory before launch of new releases.

## License

Apache License 2.0, matching the retail and Professional projects. Retain required notices and attribution for reused components.
