# Vendored cryptographic libraries

Unmodified files from bc1q21/bc1q21, commit
e0dc9a47bb8aa08f079d913edc699078c11ab22e, path
Frontend/static/modules/. Git objects verified using git hash-object:

| File | Retail blob SHA |
|---|---|
| bip32.bundle.js | 7bc9d29955886dd4173de9e1e1839016ff2f72ff |
| bip39.bundle.js | 9a4016ff908576a9e74dd1c52932b04e9e69bb78 |
| btc-signer.js | 79e82f20195f83e0fa8d11f260c4fc393ebd8d3f |
| scure.wordlist.english.js | 5e9a098b506b10046762182c8b6ff89218bf8fc8 |

All embedded license notices remain intact. See licenses/ for the
MIT license texts of @scure/bip32, @scure/bip39, @scure/btc-signer,
@scure/base, @noble/hashes, @noble/curves and micro-packed. These
license files were obtained from the respective upstream paulmillr
GitHub repositories. The parent Fundraiser code remains Apache-2.0.
The original wordlist is part of the BIP39 ecosystem. No third-party
dependency updates are included. Separate independent dependency review
and integrity controls are required for browser production integration.

Verify locally from the repository root: sha256sum --check vendor/SHA256SUMS.

Phase 4: qrcode.min.js is the unmodified Retail QRCode.js blob
993e88f396640f881b69f98db7a4d17401ef83ca from the same pinned commit.
Upstream MIT notice: licenses/qrcodejs.txt (davidshimjs/qrcodejs).
No remote QR service. The local renderer draws the matrix with an
integer module size and a four-module quiet zone.
