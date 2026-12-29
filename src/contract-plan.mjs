// Browser-compatible, public-data-only Phase 3a planning primitives.
// No signing, network access, storage, key derivation or broadcast.
export const DERIVATION_PATH = "m/84'/0'/0'/1/0";
export const SETUP_FEE_SATS = 1000;
export const PROPOSED_MIN_CONTRIBUTION_SATS = 10000;
export const MAX_DATE = '2105-12-31';
export const INPUT_SEQUENCE = 0xfffffffd;
export const MAX_BATCH_INPUTS = 500;
const MAX_MONEY = 2100000000000000;
export const MAX_TIMESTAMP = Date.parse(MAX_DATE + 'T00:00:00Z') / 1000;
const HEX_TXID = /^[0-9a-f]{64}$/;
const P2SH_SCRIPT = /^a914[0-9a-f]{40}87$/;
const P2WPKH_SCRIPT = /^0014[0-9a-f]{40}$/;
const fail = message => { throw new Error(message); };
function sats(n, name, minimum = 1) {
  if (!Number.isSafeInteger(n) || n < minimum || n > MAX_MONEY) fail('Invalid ' + name);
  return n;
}
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
function timestamp(n) {
  if (!Number.isSafeInteger(n) || n < 500000000 || n > MAX_TIMESTAMP) fail('Invalid locktime');
  return n;
}
function total(rows) {
  return rows.reduce((s, row) => sats(s + row.value, 'total', 0), 0);
}
export function dateToLocktime(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('Invalid release date');
  const n = Date.parse(date + 'T00:00:00Z') / 1000;
  timestamp(n);
  if (new Date(n * 1000).toISOString().slice(0, 10) !== date) fail('Invalid release date');
  return n;
}
// BIP65: positive, minimally encoded script number, not a block height.
// Public key must be obtained from the vetted BIP32 library; point validation
// and address encoding belong to the cryptographic adapter (not this module).
export function redeemScriptFor(locktime, compressedPublicKey) {
  let n = timestamp(locktime);
  if (typeof compressedPublicKey !== 'string' ||
      !/^(02|03)[0-9a-f]{64}$/.test(compressedPublicKey)) fail('Invalid compressed public key encoding');
  const bytes = [];
  while (n > 0) { bytes.push(n % 256); n = Math.floor(n / 256); }
  if (bytes.at(-1) & 0x80) bytes.push(0);
  return hex([bytes.length, ...bytes, 0xb1, 0x75, 0x21]) + compressedPublicKey + 'ac';
}
export function creationTerms(date, chainMedianTime, miningFeeSats,
                              contributionSats = PROPOSED_MIN_CONTRIBUTION_SATS) {
  const locktime = dateToLocktime(date);
  if (!Number.isSafeInteger(chainMedianTime) || chainMedianTime < 500000000 ||
      locktime <= chainMedianTime) fail('Release date must be in the future');
  sats(contributionSats, 'initial contribution', PROPOSED_MIN_CONTRIBUTION_SATS);
  sats(miningFeeSats, 'initial mining fee');
  return {
    locktime, date, derivationPath: DERIVATION_PATH,
    contributionSats, setupFeeSats: SETUP_FEE_SATS, miningFeeSats,
    requiredSats: sats(contributionSats + SETUP_FEE_SATS + miningFeeSats, 'initial total')
  };
}
export function isMature(locktime, medianTimePast) {
  timestamp(locktime);
  if (!Number.isSafeInteger(medianTimePast) || medianTimePast < 500000000) fail('Invalid chain time');
  // Absolute timestamp finality uses previous-block median time past (BIP113).
  return medianTimePast > locktime;
}
function outpoint(record) {
  if (!record || typeof record.txid !== 'string' || !HEX_TXID.test(record.txid) ||
      !Number.isSafeInteger(record.vout) || record.vout < 0 || record.vout > 0xffffffff)
    fail('Invalid outpoint');
  return record.txid + ':' + record.vout;
}
// This is a reconciliation boundary, NOT an RPC client or raw transaction
// verifier. Both records must be supplied by a later adapter, which must get
// a fresh node snapshot and independently decode/hash the full funding tx.
// Do not assume that matching caller-supplied records prove blockchain state.
export function reconcileAddressOutputs({ contractScript, listed, decodedPrevouts,
                                          fresh, complete }) {
  if (fresh !== true || complete !== true) fail('Incomplete or stale address snapshot');
  if (typeof contractScript !== 'string' || !P2SH_SCRIPT.test(contractScript)) fail('Invalid contract script');
  if (!Array.isArray(listed) || !Array.isArray(decodedPrevouts)) fail('Invalid output records');
  const decoded = new Map();
  for (const row of decodedPrevouts) {
    const key = outpoint(row);
    if (decoded.has(key)) fail('Duplicate decoded outpoint');
    sats(row.value, 'decoded output', 0);
    if (row.scriptPubKey !== contractScript) fail('Funding script mismatch');
    decoded.set(key, row);
  }
  const seen = new Set(), confirmed = [], pending = [];
  for (const row of listed) {
    const key = outpoint(row);
    if (seen.has(key)) fail('Duplicate listed outpoint');
    seen.add(key);
    sats(row.value, 'listed value', 0);
    if (typeof row.confirmed !== 'boolean') fail('Unknown confirmation state');
    const prevout = decoded.get(key);
    if (!prevout || prevout.value !== row.value) fail('Funding amount or outpoint mismatch');
    const entry = {txid: row.txid, vout: row.vout, value: row.value};
    if (!row.confirmed && row.pendingReason === 'immature-coinbase') entry.pendingReason = row.pendingReason;
    (row.confirmed ? confirmed : pending).push(entry);
  }
  if (seen.size !== decoded.size) fail('Decoded outputs do not match address snapshot');
  return {confirmed, pending, confirmedSats: total(confirmed), pendingSats: total(pending)};
}
// Conservative planning only. A signer must independently revalidate the
// selected outpoints, actual address/script, size, fee and destination.
export function planRelease({locktime, medianTimePast, contractScript, listed,
                            decodedPrevouts, fresh, complete, destinationScript,
                            feeRate, maxTotalFeeSats}) {
  if (typeof destinationScript !== 'string' || !P2WPKH_SCRIPT.test(destinationScript))
    fail('Phase 3a requires a native SegWit P2WPKH destination script');
  if (!Number.isSafeInteger(feeRate) || feeRate < 1 || feeRate > 1000) fail('Invalid fee rate');
  sats(maxTotalFeeSats, 'maximum total fee');
  const reconciled = reconcileAddressOutputs({contractScript, listed, decodedPrevouts, fresh, complete});
  const mature = isMature(locktime, medianTimePast);
  const base = {...reconciled, locktime, mature, feeRate, destinationScript};
  if (!mature) return {...base, batches: [], deferred: reconciled.confirmed.map(row => ({...row, reason:'locked'})), totalFeeSats: 0, netSats: 0};
  // A 42-byte CLTV redeem script and maximum canonical signature fit
  // within a 160-byte legacy input; 50-byte overhead includes P2WPKH output.
  // 500 inputs gives a conservative upper bound of 80,050 vbytes.
  const marginalCost = 160 * feeRate;
  const deferred = reconciled.confirmed.filter(row => row.value <= marginalCost)
    .map(row => ({...row, reason:'uneconomic-at-selected-rate'}));
  const candidates = reconciled.confirmed.filter(row => row.value > marginalCost)
    .sort((a,b) => b.value - a.value || a.txid.localeCompare(b.txid) || a.vout - b.vout);
  const batches = [];
  let totalFeeSats = 0, netSats = 0;
  for (let start = 0; start < candidates.length; start += MAX_BATCH_INPUTS) {
    const inputs = candidates.slice(start, start + MAX_BATCH_INPUTS);
    const inputSats = total(inputs);
    const maximumVbytes = 50 + inputs.length * 160;
    const feeSats = maximumVbytes * feeRate;
    const outputSats = inputSats - feeSats;
    // Conservative minimum output policy for this draft; actual dust policy
    // and network fee bounds must be checked by the production signer.
    if (outputSats < 1000) {
      deferred.push(...inputs.map(row => ({...row, reason:'batch-net-below-minimum'})));
      continue;
    }
    if (totalFeeSats + feeSats > maxTotalFeeSats) fail('Planned fees exceed the approved maximum');
    batches.push({inputs, inputSats, feeSats, outputSats, maximumVbytes,
      locktime, sequence:INPUT_SEQUENCE, destinationScript});
    totalFeeSats += feeSats; netSats += outputSats;
  }
  if (netSats + totalFeeSats + total(deferred) !== reconciled.confirmedSats)
    fail('Release accounting mismatch');
  return {...base, batches, deferred, totalFeeSats, netSats};
}
