/**
 * Stateful accounts of protocol Vienna: keyrings, tza addresses, the upgrade of a user account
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
  signaturePrefixes,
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
// Vienna keeps the whole 32-byte Blake2b hash (see its Authenticator_repr.Hash): a keyring is
// chosen by its owner, so a 20-byte hash could be collided offline.
const AUTHENTICATOR_HASH_SIZE = 32;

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
  /**
   * Its proof of possession for the account on the chain (protocol Vienna): the key's signature
   * of {@link keyProofOfPossessionMessage}, plainly for every key but BLS, which signs it as a
   * proof of possession. Every key given to `%set_keys` or `%add_key` comes with one. It is not
   * part of the keyring, of its authenticator hash or of a tza address.
   */
  proof?: string;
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

// The signature prefixes of the proofs of each kind of key: a 64-byte signature may also be a
// generic `sig...`, whose scheme its binary form omits, as Vienna's `keyring_proof_has_key_scheme`.
const proofPrefixOfKey: [PrefixV2, PrefixV2][] = [
  [PrefixV2.Ed25519PublicKey, PrefixV2.Ed25519Signature],
  [PrefixV2.Secp256k1PublicKey, PrefixV2.Secp256k1Signature],
  [PrefixV2.P256PublicKey, PrefixV2.P256Signature],
  [PrefixV2.BLS12_381PublicKey, PrefixV2.BLS12_381Signature],
  [PrefixV2.MLDSA44PublicKey, PrefixV2.MLDSA44Signature],
  [PrefixV2.SLHDSAPublicKey, PrefixV2.SLHDSASignature],
];

// The proof of a key entering a keyring by `%set_keys` or `%add_key`: required, of the key's scheme.
function checkedProof({ name, publicKey, proof }: NamedKey): string {
  if (proof === undefined) {
    throw new ParameterValidationError(
      `The key "${name}" enters the keyring with its proof of possession (proof)`,
      ValidationResult.OTHER
    );
  }
  const [, keyPrefix] = b58DecodeAndCheckPrefix(publicKey);
  const expected = proofPrefixOfKey.find(([k]) => k === keyPrefix)?.[1];
  const [bytes, proofPrefix] = b58DecodeAndCheckPrefix(proof, signaturePrefixes);
  const generic64 =
    proofPrefix === PrefixV2.GenericSignature &&
    bytes.length === 64 &&
    [PrefixV2.Ed25519Signature, PrefixV2.Secp256k1Signature, PrefixV2.P256Signature].includes(
      expected as PrefixV2
    );
  if (expected === undefined || (proofPrefix !== expected && !generic64)) {
    throw new ParameterValidationError(
      `The proof of the key "${name}" is not a signature of its scheme`,
      ValidationResult.OTHER
    );
  }
  return proof;
}

// An entry given to %set_keys or %add_key: `Pair name (Pair key proof)`, of type
// `pair (string %name) (key %key) (signature %proof_of_possession)`, as Vienna's octez-client
// writes it (`keyring_entry_node`).
function keyEntry(key: NamedKey): MichelsonData {
  const proof = checkedProof(key);
  return {
    prim: 'Pair',
    args: [
      { string: key.name },
      { prim: 'Pair', args: [{ string: key.publicKey }, { string: proof }] },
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
 * The authenticator hash of an account whose keyring holds `keys` (in this order): the 32-byte
 * Blake2b hash of the code hash of the keyring and of its storage. The named-key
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
  /** The public key of its rescue key, an SLH-DSA-SHA2-128s key (SLpk...). */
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
 * The statement which the key of an account signs to acknowledge its upgrade, exactly as the
 * protocol rebuilds it (Vienna's `Upgrader.acknowledgment_statement`). A wallet shows it to the
 * user, who signs its PACK (see {@link packUpgradeConsent}) with the generic payload signing of
 * their wallet (e.g. a MICHELINE payload).
 */
export function upgradeConsentStatement(params: UpgradeConsentParams): string {
  checkUpgradeParams(params);
  const { account, chainId, rescuePublicKey } = params;
  return (
    `Tezos: upgrade account ${account} on chain ${chainId} to a stateful account with rescue ` +
    `key ${rescuePublicKey}. The rescue key cannot recover a lost key. It can be used to ` +
    `recover the funds of this account if the network deprecates an insecure signature scheme.`
  );
}

/**
 * The bytes which the key of the account signs as its acknowledgment of its upgrade: the PACK of
 * the statement (0x05, then the Micheline string), with no watermark.
 * @returns the bytes, in hexadecimal
 */
export function packUpgradeConsent(params: UpgradeConsentParams): string {
  return packDataBytes({ string: upgradeConsentStatement(params) }, { prim: 'string' }).bytes;
}

/**
 * Whether `signature` is a valid acknowledgment of `account` of its upgrade: a signature of the
 * packed statement by `publicKey`, the key of the address of the account (its revealed key). The
 * upgrader refuses a call whose acknowledgment is not valid.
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

// The binary (Optimized) forms of a key and of a signature, as Michelson bytes.
const keyBytes = (publicKey: string) => b58DecodePublicKey(publicKey, 'hex');
const signatureBytes = (signature: string) =>
  buf2hex(b58DecodeAndCheckPrefix(signature, signaturePrefixes, true));

/**
 * The parameter of the call to the upgrader (entrypoint `upgrade`, 0 tez, sent by the account
 * itself) which upgrades an account, of type
 * `pair (key %rescue_key) (pair (signature %rescue_proof) (signature %acknowledgment))`: its
 * rescue key, the proof of possession of the rescue key for this account and chain (see
 * {@link rescueKeyProofMessage}), and its acknowledgment (see {@link packUpgradeConsent}). The
 * keyring of the account becomes `{default: <its revealed key>; rescue_key: <the rescue key>}`.
 */
export function upgradeParameter({
  rescuePublicKey,
  rescueProof,
  consent,
}: {
  /** The rescue key (SLpk...). */
  rescuePublicKey: string;
  /** Its proof of possession (SLsig...). */
  rescueProof: string;
  /** The acknowledgment, signed by the key of the account (edsig..., spsig1..., ...). */
  consent: string;
}): EntrypointParameter {
  checkRescuePublicKey(rescuePublicKey);
  checkRescueProof(rescueProof);
  return {
    entrypoint: UPGRADER_ENTRYPOINT,
    value: {
      prim: 'Pair',
      args: [
        { bytes: keyBytes(rescuePublicKey) },
        {
          prim: 'Pair',
          args: [{ bytes: signatureBytes(rescueProof) }, { bytes: signatureBytes(consent) }],
        },
      ],
    },
  };
}

/**
 * The parameter of `%set_keys`: replaces the keys of the keyring of the account. Every key comes
 * with its proof of possession (`proof`), even if it is already in the keyring, the rescue key
 * included.
 */
export function setKeysParameter(keys: NamedKey[]): EntrypointParameter {
  validateKeyring(keys);
  return {
    entrypoint: 'set_keys',
    value: keys.map(keyEntry) as MichelsonData,
  };
}

/**
 * The parameter of `%add_key`: adds a key (whose name must be new) to the keyring, with its
 * proof of possession (`proof`).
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

// Rescue keys and proofs of possession.

/** The name of the rescue key in the keyring of an upgraded account. */
export const RESCUE_KEY_NAME = 'rescue_key';

const PROOF_OF_POSSESSION_LABEL = 'Tezos proof of possession';

/** Fails unless `publicKey` is the key of a rescue key: an SLH-DSA-SHA2-128s key (SLpk...). */
export function checkRescuePublicKey(publicKey: string): void {
  try {
    b58DecodeAndCheckPrefix(publicKey, [PrefixV2.SLHDSAPublicKey]);
  } catch {
    throw new ParameterValidationError(
      'Invalid rescue key: expected an SLH-DSA-SHA2-128s public key (SLpk...)',
      ValidationResult.OTHER
    );
  }
}

/** Fails unless `proof` is an SLH-DSA-SHA2-128s signature (SLsig...). */
export function checkRescueProof(proof: string): void {
  try {
    b58DecodeAndCheckPrefix(proof, [PrefixV2.SLHDSASignature]);
  } catch {
    throw new ParameterValidationError(
      'Invalid rescue key proof: expected an SLH-DSA-SHA2-128s signature (SLsig...)',
      ValidationResult.OTHER
    );
  }
}

/**
 * The message which a key signs as its proof of possession when it enters the keyring of an
 * account (a rescue key at the upgrade, any key of `%set_keys`, `%add_key` or an Init_account),
 * as Vienna's `Operation_repr.proof_message` builds it: the string "Tezos proof of possession",
 * the chain identifier, then the binary encodings of the account and of the public key. It binds
 * the key to an account and a chain. A key other than BLS signs it plainly (the Blake2b digest,
 * no watermark); a BLS key signs it as a proof of possession.
 * @returns the message, in hexadecimal
 */
export function keyProofOfPossessionMessage({
  chainId,
  account,
  publicKey,
}: {
  chainId: string;
  /** A user account (tz1 to tz4) or a tza account. */
  account: string;
  publicKey: string;
}): string {
  return buf2hex(
    concat(
      stringBytes(PROOF_OF_POSSESSION_LABEL),
      b58DecodeAndCheckPrefix(chainId, [PrefixV2.ChainID], true),
      b58DecodeAccountHash(account, 'array'),
      b58DecodePublicKey(publicKey, 'array')
    )
  );
}

/** The message which the rescue key signs as its proof of possession for an account. */
export function rescueKeyProofMessage({
  chainId,
  account,
  rescuePublicKey,
}: {
  chainId: string;
  account: string;
  rescuePublicKey: string;
}): string {
  checkRescuePublicKey(rescuePublicKey);
  return keyProofOfPossessionMessage({ chainId, account, publicKey: rescuePublicKey });
}

/**
 * Whether `proof` is a valid proof of possession of `publicKey` for an account and chain, for a
 * key other than BLS (whose proof is a proof-of-possession signature, which this does not check).
 */
export function verifyKeyProof(params: {
  chainId: string;
  account: string;
  publicKey: string;
  proof: string;
}): boolean {
  try {
    if (isBlsPublicKey(params.publicKey)) return false;
    checkedProof({ name: 'key', publicKey: params.publicKey, proof: params.proof });
    return verifySignature(keyProofOfPossessionMessage(params), params.publicKey, params.proof);
  } catch {
    return false;
  }
}

const concat = (...parts: Uint8Array[]) => parts.reduce((a, b) => mergebuf(a, b));

/**
 * Whether `proof` is a valid proof of possession of a rescue key for an account and chain, as the
 * upgrader checks it. A wallet checks a proof before submitting it, as the protocol rejects an
 * invalid one.
 */
export function verifyRescueKeyProof(params: {
  chainId: string;
  account: string;
  rescuePublicKey: string;
  proof: string;
}): boolean {
  try {
    checkRescueProof(params.proof);
    return verifySignature(rescueKeyProofMessage(params), params.rescuePublicKey, params.proof);
  } catch {
    return false;
  }
}
