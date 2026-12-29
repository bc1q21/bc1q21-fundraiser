# Independent recovery (development draft)

This is a self-contained recovery method, separate from the eventual
retail Fundraiser interface. It needs the original private recovery
JSON package and access to a trusted Bitcoin Core node. It does not need
a bc1q21 account, server, campaign story, original funding transaction,
or record of the setup fee. No words or private keys are sent to the node.

**Not approved for live use yet.** The Phase 3c tests use regtest funds.
Keep the exact private package securely backed up; the browser only
reads the local file, and neither browser cleanup nor file deletion can
guarantee forensic erasure.

## Build the offline recovery file

From a verified checkout of this repository, using a locally installed
Node.js runtime (the builder has no npm dependencies):

```sh
node tools/build-offline-recovery.mjs fundraiser-independent-recovery.html
```

The builder verifies the four vendored library digests, deterministically
embeds the exact checked source and MIT licenses, and prints the HTML
SHA256. It refuses to overwrite an existing file. Save a verified copy
along with your recovery package when the feature is approved.
The HTML uses a hash-only inline script/style policy and
`connect-src 'none'`. Open it from your file manager; it does not rely on
external scripts, a website, or an internet connection.

## Discover current deposits using your own node

Run the public-only helper on the machine with a verified, fully synced
Bitcoin Core node and authenticated `bitcoin-cli` configured locally.
The examples deliberately use regtest. Supply the actual **public**
contract address from your own verified recovery package, not any
private words. The command writes a new snapshot file; it never
overwrites an existing file.

```sh
node tools/core-snapshot.mjs regtest PUBLIC_CONTRACT_ADDRESS snapshot.json
```

For a pruned node, historical raw funding transactions may be missing.
An optional final argument is a local directory containing verified
public raw transaction hex files named by txid plus `.hex`. The tool
validates each raw transaction against the node's current outpoint and
the browser independently verifies it again. Missing data fails closed.
The full scan is expensive and intentionally bounded. Do not run it
against a node you do not administer, or expose it as an unrestricted
public endpoint. If the mempool/size limit is exceeded, the node tip
changes, or the scan is partial, no complete snapshot is produced.

## Review and sign a batch offline

1. Open the saved HTML and choose the local private recovery JSON.
   Verify the reconstructed network, contract address and release date.
2. Import the public snapshot, enter the recipient's native SegWit
   address and set the desired miner fee rate and total fee ceiling.
3. Click **Review eligible deposits**. Confirm the public contract,
   recipient, selected inputs, miner fee, output amount, pending and
   deferred outputs. Before signing, obtain another fresh public
   snapshot from your trusted node and select it in the refreshed
   snapshot field. Explicitly acknowledge the displayed review.
4. Sign the first reviewed batch. The tool checks the new snapshot
   against the approved review, verifies signatures and outputs,
   and creates an intentionally downloadable signed JSON file. It
   never broadcasts. Keep the original private recovery file.
5. Before any broadcast, use a trusted node to validate the signed
   transaction and actual miner fee:

```sh
node tools/core-preflight.mjs regtest fundraiser-signed-transaction.json
```

The preflight helper calls Bitcoin Core testmempoolaccept only, never
sendrawtransaction. If the node rejects the transaction, refresh
discovery and review the reason. A successful preflight is not a
guarantee of inclusion in a block. Only after reviewing the exact
transaction and separately deciding to submit it should you use your
own node's normal raw-transaction submission procedure. The downloaded
file contains the public signed transaction hex, txid and accounting.
A signed transaction can be submitted by anyone who possesses it.
For another batch or a later deposit, repeat with a new snapshot.

Mainnet use would explicitly require the `mainnet` network and a matching
mainnet recovery file, recipient and node. No mainnet testing is authorized
by Phase 3c. The ordinary retail app will instead handle this lifecycle
in its browser interface, using the separately approved transport.

## Paper backup alternative (Phase 5a)
If the original JSON is unavailable, the standalone local HTML can reconstruct
the contract from the original 12 words, exact UTC release date and network.
Require an exact match to the independently recorded original contract address
(from the private card or public poster) before reviewing deposits. Never enter
words in a hosted web preview. This is not a recovery from words alone without
the date/address. Preserve the original JSON and paper backup if possible.

## Temporary funding balance (Phase 5d development)

The original words also derive the native SegWit temporary funding key at
m/84'/0'/0'/0/0. The contract key remains m/84'/0'/0'/1/0. The temporary
address is NOT the time-locked campaign address: excess initial funding,
failed setup funding, or later mistaken payments to that address remain
spendable before or after the release date by anyone holding the words.
The organizer should recover any excess intended for themselves before
handing the original recovery information to anyone else. Do not publish
the temporary address as the contribution address.

1. In the verified local offline recovery HTML, verify the original recovery
   JSON or the original words/date/network/public contract address.
2. Select **Unused temporary funding balance**. The tool reconstructs and
   displays the distinct funding address. Obtain a fresh trusted public
   snapshot for that address (not the campaign). Switching recovery mode
   discards the previous snapshot and approval.
3. Enter a different native SegWit address that you control, review the
   confirmed amount, every selected/pending/deferred output, fee cap,
   mining fee and net amount. A confirmed-only snapshot explicitly omits
   unconfirmed coverage. The recovery charges no additional service fee.
4. Obtain a refreshed snapshot, explicitly approve and sign locally.
   Export the signed funding-change JSON; the offline tool never submits.
   Test acceptance with your isolated trusted node before separately
   electing to submit. A failed or uncertain broadcast requires a fresh
   check. Keep the original private backup for the time-locked beneficiary.
5. Return with a fresh snapshot to claim later deposits or deferred
   economic batches. The conservative 1,000-sat minimum *net* recovery
   output is an app safety policy, not a Bitcoin consensus rule. No fee is
   paid for an empty or too-small recovery.

No mainnet pilot or public launch is authorized by this development feature.
