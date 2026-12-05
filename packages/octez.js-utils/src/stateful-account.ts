/**
 * Stateful accounts of protocol Alpha: keyrings, tza addresses, the upgrade of a user account
 * (the consent statement and the call to the upgrader), and rescue keys.
 *
 * A stateful account is controlled by a keyring of named keys, a native contract at the address
 * of the account. A user account (tz1 to tz4) upgrades in place by calling the upgrader with a
 * rescue key, its proof of possession and its consent; a tza account is created by an
 * Init_account, its address being the hash of its keyring and of a salt. Its manager operations
 * are signed by named-key signatures (see `forAuthSignedSuffix` in the local forger).
 *
 * Everything here is byte for byte what Octez computes (see the test vectors).
 */
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { packDataBytes, MichelsonData, MichelsonType } from '@tezos-x/octez.js-michel-codec';
import { PrefixV2 } from './constants';
import {
  b58DecodeAccountHash,
  b58DecodeAndCheckPrefix,
  b58DecodePublicKey,
  b58Encode,
  buf2hex,
  getPkhfromPk,
  hex2buf,
  mergebuf,
} from './encoding';
import { verifySignature } from './verify-signature';
import { ParameterValidationError, ValidationResult } from '@tezos-x/octez.js-core';

/** The address of the upgrader, the native contract which upgrades a user account. */
export const UPGRADER_ADDRESS = 'KT1UpgradeToStatefuLAccountNow2YZN5k';
/** The entrypoint of the upgrader. */
export const UPGRADER_ENTRYPOINT = 'upgrade';
/** The name of the default key of a keyring: the manager key of the account. */
export const DEFAULT_KEY_NAME = 'default';
/** The maximal number of keys of a keyring. */
export const MAX_KEYRING_KEYS = 10;
/** The maximal length of the name of a key of a keyring, in bytes. */
export const MAX_KEY_NAME_BYTES = 31;
/** The maximal length of the salt of a tza account, in bytes. */
export const MAX_TZA_SALT_BYTES = 32;
/** The entrypoints of a keyring, which only the account itself may call. */
export const KEYRING_ENTRYPOINTS = ['set_keys', 'add_key', 'remove_key'] as const;

const KEYRING_CODE_HASH_PREIMAGE = 'tezos:native-keyring:1';
const AUTHENTICATOR_HASH_SIZE = 20;

/** A named key of a keyring. */
export interface NamedKey {
  /** Its name: 1 to 31 ASCII letters, digits, '_' or '-'. */
  name: string;
  /** Its public key, in Base58Check (any scheme a keyring accepts). */
  publicKey: string;
  /**
   * For a BLS key (`BLpk...`), its proof of possession (`BLsig...`): the BLS signature of the
   * public key in the proof-of-possession domain, the same proof as for the reveal of a tz4
   * account. A BLS key enters a keyring (`Init_account`, `%set_keys`, `%add_key`) with it. It is
   * not part of the keyring, of its authenticator hash or of a tza address.
   */
  blsProof?: string;
}

/** Whether a public key is a BLS key, which enters a keyring with a proof of possession. */
export function isBlsPublicKey(publicKey: string): boolean {
  return b58DecodeAndCheckPrefix(publicKey)[1] === PrefixV2.BLS12_381PublicKey;
}

// The proof of possession of a key entering a keyring: required for a BLS key, refused for the
// others (as the keyring does: "missing_bls_proof", "unused_bls_proof").
function checkedBlsProof({ name, publicKey, blsProof }: NamedKey): string | undefined {
  if (isBlsPublicKey(publicKey)) {
    if (blsProof === undefined) {
      throw new ParameterValidationError(
        `The BLS key "${name}" enters a keyring with its proof of possession (blsProof)`,
        ValidationResult.OTHER
      );
    }
    b58DecodeAndCheckPrefix(blsProof, [PrefixV2.BLS12_381Signature]);
    return blsProof;
  }
  if (blsProof !== undefined) {
    throw new ParameterValidationError(
      `The key "${name}" is not a BLS key: it enters a keyring without proof of possession`,
      ValidationResult.OTHER
    );
  }
  return undefined;
}

/**
 * The `bls_proofs` of an Init_account: the proofs of possession of the BLS keys of the keyring,
 * one per BLS key, in the order of the keys (empty if it has no BLS key).
 * @throws {@link ParameterValidationError} if a BLS key has no proof or another key has one
 */
export function keyringBlsProofs(keys: NamedKey[]): string[] {
  return keys.map(checkedBlsProof).filter((proof): proof is string => proof !== undefined);
}

// An entry given to %set_keys or %add_key: `Pair name (Pair key bls_proof)`, of type
// `pair (string %name) (key %key) (option %bls_proof signature)`, as octez-client writes it.
function keyEntry(key: NamedKey): MichelsonData {
  const proof = checkedBlsProof(key);
  return {
    prim: 'Pair',
    args: [
      { string: key.name },
      {
        prim: 'Pair',
        args: [
          { string: key.publicKey },
          proof === undefined ? { prim: 'None' } : { prim: 'Some', args: [{ string: proof }] },
        ],
      },
    ],
  } as MichelsonData;
}

const stringBytes = (s: string) => new TextEncoder().encode(s);

/**
 * Checks that a key name is valid in a keyring, as Octez: 1 to 31 ASCII letters, digits, '_' or
 * '-'.
 * @throws {@link ParameterValidationError}
 */
export function validateKeyName(name: string): void {
  if (typeof name !== 'string' || name.length === 0) {
    throw new ParameterValidationError('The key name is empty', ValidationResult.INVALID_LENGTH);
  }
  if (stringBytes(name).length > MAX_KEY_NAME_BYTES) {
    throw new ParameterValidationError(
      `The key name "${name}" is longer than ${MAX_KEY_NAME_BYTES} bytes`,
      ValidationResult.INVALID_LENGTH
    );
  }
  if (!/^[A-Za-z0-9_-]+$/.test(name)) {
    throw new ParameterValidationError(
      `The key name "${name}" contains a character other than ASCII letters, digits, '_' and '-'`,
      ValidationResult.OTHER
    );
  }
}

/**
 * Checks the keys of a keyring as Octez does: 1 to 10 keys, with valid and distinct names, one of
 * them named "default".
 * @throws {@link ParameterValidationError}
 */
export function validateKeyring(keys: NamedKey[]): void {
  if (keys.length === 0 || keys.length > MAX_KEYRING_KEYS) {
    throw new ParameterValidationError(
      `A keyring has 1 to ${MAX_KEYRING_KEYS} keys (got ${keys.length})`,
      ValidationResult.INVALID_LENGTH
    );
  }
  const names = new Set<string>();
  for (const { name, publicKey } of keys) {
    validateKeyName(name);
    if (names.has(name)) {
      throw new ParameterValidationError(
        `The key name "${name}" appears twice in the keyring`,
        ValidationResult.OTHER
      );
    }
    names.add(name);
    b58DecodePublicKey(publicKey);
  }
  if (!names.has(DEFAULT_KEY_NAME)) {
    throw new ParameterValidationError(
      `A keyring has a key named "${DEFAULT_KEY_NAME}"`,
      ValidationResult.OTHER
    );
  }
}

/**
 * The code hash of the keyring, a native contract: the `authenticator_code_hash` of an
 * Init_account, a script expression hash.
 */
export function keyringCodeHash(): string {
  return b58Encode(keyringCodeHashBytes(), PrefixV2.ScriptExpr);
}

function keyringCodeHashBytes(): Uint8Array {
  return blake2b(stringBytes(KEYRING_CODE_HASH_PREIMAGE), { dkLen: 32 });
}

const keyringType: MichelsonType = {
  prim: 'list',
  args: [{ prim: 'pair', args: [{ prim: 'string' }, { prim: 'key' }] }],
};

/**
 * The storage of a keyring holding `keys`, in the optimized form which Octez requires for the
 * initial storage of an Init_account: a list of pairs of a name and the binary public key.
 */
export function keyringStorage(keys: NamedKey[]): MichelsonData {
  validateKeyring(keys);
  return keys.map(({ name, publicKey }) => ({
    prim: 'Pair',
    args: [{ string: name }, { bytes: b58DecodePublicKey(publicKey) }],
  })) as MichelsonData;
}

// The binary (Micheline) encoding of the storage of a keyring: its PACK without the 0x05 byte.
function keyringStorageBytes(keys: NamedKey[]): Uint8Array {
  const packed = hex2buf(packDataBytes(keyringStorage(keys), keyringType).bytes);
  return packed.subarray(1);
}

/**
 * The authenticator hash of an account whose keyring holds `keys` (in this order): the first 20
 * bytes of the Blake2b hash of the code hash of the keyring and of its storage. The named-key
 * signatures of the account carry it and sign it.
 * @returns the hash, in hexadecimal
 */
export function computeAuthenticatorHash(keys: NamedKey[]): string {
  const digest = blake2b(mergebuf(keyringCodeHashBytes(), keyringStorageBytes(keys)), {
    dkLen: 32,
  });
  return buf2hex(digest.subarray(0, AUTHENTICATOR_HASH_SIZE));
}

/**
 * The address of the tza account committed by a keyring and a salt: the Blake2b-160 hash of the
 * authenticator code hash of the keyring, of its storage and of the salt. It can be computed, shared and
 * funded before the account exists on chain; an Init_account creates it.
 *
 * A tza address commits to its keyring with a 20-byte hash: never rely on a tza address whose
 * keyring and salt were chosen by an untrusted party, unless you initialize it yourself.
 * @param keys the keys of the keyring, in order
 * @param salt at most 32 bytes, in hexadecimal
 */
export function computeTzaAddress(keys: NamedKey[], salt: string): string {
  const saltBytes = hex2buf(salt);
  if (saltBytes.length > MAX_TZA_SALT_BYTES) {
    throw new ParameterValidationError(
      `The salt of a tza account is at most ${MAX_TZA_SALT_BYTES} bytes`,
      ValidationResult.INVALID_LENGTH
    );
  }
  const preimage = mergebuf(mergebuf(keyringCodeHashBytes(), keyringStorageBytes(keys)), saltBytes);
  return b58Encode(blake2b(preimage, { dkLen: 20 }), PrefixV2.TzaAccountHash);
}

/** The parameters of the upgrade of a user account to a stateful account. */
export interface UpgradeConsentParams {
  /** The account which upgrades (tz1 to tz4). */
  account: string;
  /** The chain (Net...). */
  chainId: string;
  /** The LMS public key of its rescue key, in hexadecimal (56 bytes). */
  rescuePublicKey: string;
}

function checkUpgradeParams({ account, chainId, rescuePublicKey }: UpgradeConsentParams) {
  // Only tz1 to tz4 accounts exist, hence upgrade: tz5, tz6 and tz7 hashes are only key hashes.
  b58DecodeAndCheckPrefix(account, [
    PrefixV2.Ed25519PublicKeyHash,
    PrefixV2.Secp256k1PublicKeyHash,
    PrefixV2.P256PublicKeyHash,
    PrefixV2.BLS12_381PublicKeyHash,
  ]);
  b58DecodeAndCheckPrefix(chainId, [PrefixV2.ChainID]);
  checkRescuePublicKey(rescuePublicKey);
}

/**
 * The statement which the key of an account signs to consent to its upgrade, as the protocol
 * rebuilds it. A wallet shows it to the user, who signs its PACK (see {@link packUpgradeConsent})
 * with the generic payload signing of their wallet (e.g. a MICHELINE payload).
 */
export function upgradeConsentStatement(params: UpgradeConsentParams): string {
  checkUpgradeParams(params);
  const { account, chainId, rescuePublicKey } = params;
  return (
    `Tezos: upgrade account ${account} on chain ${chainId} to a stateful account with rescue ` +
    `key ${rescuePublicKey.toLowerCase()}. The rescue key cannot recover a lost key. It can be ` +
    `used to recover the funds of this account if the network deprecates an insecure signature ` +
    `scheme.`
  );
}

/**
 * The bytes which the key of the account signs as its consent to its upgrade: the PACK of the
 * statement (0x05, then the Micheline string), with no watermark.
 * @returns the bytes, in hexadecimal
 */
export function packUpgradeConsent(params: UpgradeConsentParams): string {
  return packDataBytes({ string: upgradeConsentStatement(params) }, { prim: 'string' }).bytes;
}

/**
 * Whether `signature` is a valid consent of `account` to its upgrade: a signature of the packed
 * statement by `publicKey`, the key of the address of the account (its revealed key). The
 * upgrader refuses a call whose consent is not valid.
 */
export function verifyUpgradeConsent(
  params: UpgradeConsentParams & { publicKey: string; signature: string }
): boolean {
  if (getPkhfromPk(params.publicKey) !== params.account) {
    return false;
  }
  return verifySignature(packUpgradeConsent(params), params.publicKey, params.signature);
}

/** A Michelson parameter of a call to a contract. */
export interface EntrypointParameter {
  entrypoint: string;
  value: MichelsonData;
}

/**
 * The parameter of the call to the upgrader (entrypoint `upgrade`, 0 tez, sent by the account
 * itself, last in its batch) which upgrades an account: its rescue key, the proof of possession of
 * the rescue key for this account, and its consent.
 */
export function upgradeParameter({
  rescuePublicKey,
  rescueProof,
  consent,
}: {
  rescuePublicKey: string;
  rescueProof: string;
  consent: string;
}): EntrypointParameter {
  checkRescuePublicKey(rescuePublicKey);
  checkRescueProof(rescueProof);
  return {
    entrypoint: UPGRADER_ENTRYPOINT,
    value: {
      prim: 'Pair',
      args: [
        { bytes: rescuePublicKey.toLowerCase() },
        { prim: 'Pair', args: [{ bytes: rescueProof.toLowerCase() }, { string: consent }] },
      ],
    },
  };
}

/**
 * The parameter of `%set_keys`: replaces the keys of the keyring of the account. Every BLS key
 * comes with its proof of possession (`blsProof`), even if it is already in the keyring.
 */
export function setKeysParameter(keys: NamedKey[]): EntrypointParameter {
  validateKeyring(keys);
  return {
    entrypoint: 'set_keys',
    value: keys.map(keyEntry) as MichelsonData,
  };
}

/**
 * The parameter of `%add_key`: adds a key (whose name must be new) at the head of the keyring. A
 * BLS key comes with its proof of possession (`blsProof`).
 */
export function addKeyParameter(key: NamedKey): EntrypointParameter {
  validateKeyName(key.name);
  b58DecodePublicKey(key.publicKey);
  return {
    entrypoint: 'add_key',
    value: keyEntry(key),
  };
}

/** The parameter of `%remove_key`: removes a key (which must exist) from the keyring. */
export function removeKeyParameter(name: string): EntrypointParameter {
  validateKeyName(name);
  return { entrypoint: 'remove_key', value: { string: name } };
}

// Rescue keys: LMS (RFC 8554) public keys, with LMS_SHA256_M32_H5 and LMOTS_SHA256_N32_W8.
const LMS_TYPE = 5;
const LMOTS_TYPE = 4;
const N = 32;
const P = 34;
const CHAIN_MAX = 255;
const HEIGHT = 5;
const LEAVES = 1 << HEIGHT;
/** The size of the public key of a rescue key, in bytes. */
export const RESCUE_PUBLIC_KEY_SIZE = 4 + 4 + 16 + N;
/** The size of an LMS signature (a proof of possession), in bytes. */
export const RESCUE_PROOF_SIZE = 4 + (4 + N + P * N) + 4 + HEIGHT * N;
const OFFSET_LMS_TYPE = 4 + 4 + N + P * N;
const D_PBLC = 0x8080;
const D_MESG = 0x8181;
const D_LEAF = 0x8282;
const D_INTR = 0x8383;
const PROOF_OF_POSSESSION_DOMAIN = 'Tezos rescue key proof of possession';

const u32 = (i: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, i);
  return b;
};
const u16 = (i: number) => new Uint8Array([(i >> 8) & 0xff, i & 0xff]);
const readU32 = (b: Uint8Array, offset: number) =>
  new DataView(b.buffer, b.byteOffset + offset, 4).getUint32(0);
const concat = (...parts: Uint8Array[]) => parts.reduce((a, b) => mergebuf(a, b));
const isHex = (s: string, bytes: number) =>
  typeof s === 'string' && new RegExp(`^[0-9a-fA-F]{${bytes * 2}}$`).test(s);

function checkRescuePublicKey(publicKey: string) {
  if (
    !isHex(publicKey, RESCUE_PUBLIC_KEY_SIZE) ||
    readU32(hex2buf(publicKey), 0) !== LMS_TYPE ||
    readU32(hex2buf(publicKey), 4) !== LMOTS_TYPE
  ) {
    throw new ParameterValidationError(
      'Invalid rescue key: expected an LMS_SHA256_M32_H5 / LMOTS_SHA256_N32_W8 public key ' +
        `(${RESCUE_PUBLIC_KEY_SIZE} bytes in hexadecimal)`,
      ValidationResult.OTHER
    );
  }
}

function checkRescueProof(proof: string) {
  const b = isHex(proof, RESCUE_PROOF_SIZE) ? hex2buf(proof) : undefined;
  if (
    b === undefined ||
    readU32(b, 4) !== LMOTS_TYPE ||
    readU32(b, OFFSET_LMS_TYPE) !== LMS_TYPE ||
    readU32(b, 0) >= LEAVES
  ) {
    throw new ParameterValidationError(
      `Invalid rescue key proof: expected an LMS signature (${RESCUE_PROOF_SIZE} bytes in hexadecimal)`,
      ValidationResult.OTHER
    );
  }
}

/**
 * The message which the rescue key signs as its proof of possession for an account: the string
 * "Tezos rescue key proof of possession", the chain identifier, the binary encoding of the
 * account and the public key of the rescue key. It binds the key to an account and a chain. The
 * proof must be signed by the first one-time leaf (leaf 0) of the key.
 * @returns the message, in hexadecimal
 */
export function rescueKeyProofMessage({
  chainId,
  account,
  rescuePublicKey,
}: {
  chainId: string;
  /** A user account (tz1 to tz4) or a tza account. */
  account: string;
  rescuePublicKey: string;
}): string {
  checkRescuePublicKey(rescuePublicKey);
  return buf2hex(
    concat(
      stringBytes(PROOF_OF_POSSESSION_DOMAIN),
      b58DecodeAndCheckPrefix(chainId, [PrefixV2.ChainID], true),
      b58DecodeAccountHash(account, 'array'),
      hex2buf(rescuePublicKey)
    )
  );
}

/**
 * Verifies an LMS signature (RFC 8554, LMS_SHA256_M32_H5 with LMOTS_SHA256_N32_W8), as Octez.
 * @param publicKey the LMS public key, in hexadecimal
 * @param signature the LMS signature, in hexadecimal
 * @param message the message, in hexadecimal
 */
export function verifyLmsSignature(publicKey: string, signature: string, message: string): boolean {
  try {
    checkRescuePublicKey(publicKey);
    checkRescueProof(signature);
  } catch {
    return false;
  }
  const pk = hex2buf(publicKey);
  const s = hex2buf(signature);
  const msg = hex2buf(message);
  const identifier = pk.subarray(8, 24);
  const root = pk.subarray(24, 24 + N);
  const q = readU32(s, 0);
  const randomizer = s.subarray(8, 8 + N);
  const qHash = sha256(concat(identifier, u32(q), u16(D_MESG), randomizer, msg));
  let checksum = 0;
  for (const byte of qHash) checksum += CHAIN_MAX - byte;
  const digits = concat(qHash, u16(checksum));
  const tops: Uint8Array[] = [];
  for (let i = 0; i < P; i++) {
    let tmp = s.subarray(8 + N + i * N, 8 + N + (i + 1) * N);
    for (let j = digits[i]; j < CHAIN_MAX; j++) {
      tmp = sha256(concat(identifier, u32(q), u16(i), new Uint8Array([j]), tmp));
    }
    tops.push(tmp);
  }
  const otsPublicKey = sha256(concat(identifier, u32(q), u16(D_PBLC), ...tops));
  let nodeNumber = LEAVES + q;
  let tmp = sha256(concat(identifier, u32(nodeNumber), u16(D_LEAF), otsPublicKey));
  for (let level = 0; nodeNumber > 1; level++) {
    const offset = OFFSET_LMS_TYPE + 4 + level * N;
    const sibling = s.subarray(offset, offset + N);
    const parent = nodeNumber >> 1;
    tmp =
      nodeNumber & 1
        ? sha256(concat(identifier, u32(parent), u16(D_INTR), sibling, tmp))
        : sha256(concat(identifier, u32(parent), u16(D_INTR), tmp, sibling));
    nodeNumber = parent;
  }
  return tmp.every((byte, i) => byte === root[i]);
}

/**
 * Whether `proof` is a valid proof of possession of a rescue key for an account, as the protocol
 * checks it: an LMS signature of {@link rescueKeyProofMessage} by the first leaf (leaf 0) of the
 * key. A dapp checks a proof before submitting it, as the protocol rejects an invalid one.
 */
export function verifyRescueKeyProof(params: {
  chainId: string;
  account: string;
  rescuePublicKey: string;
  proof: string;
}): boolean {
  const { proof, rescuePublicKey } = params;
  if (!isHex(proof, RESCUE_PROOF_SIZE) || readU32(hex2buf(proof), 0) !== 0) {
    return false;
  }
  return verifyLmsSignature(rescuePublicKey, proof, rescueKeyProofMessage(params));
}
