/**
 * Signatures of operations, as they are forged after the contents of an operation: the plain
 * signatures of Tezos, and the named-key signatures (`For_auth`) of the manager and voting operations of
 * stateful accounts (protocol Vienna).
 *
 * In binary, a signed operation is its branch, its contents, an optional element carrying the
 * part of the signature which is not in the last 64 bytes, then the last 64 bytes of the
 * signature:
 * - a plain signature longer than 64 bytes (BLS, ML-DSA-44, FAEST-128f, SLH-DSA) appends an
 *   element of tag 0xff: the tag of its scheme (for SLH-DSA, one per signature length) and the
 *   first bytes of the signature;
 * - a named-key signature appends an element of tag 0xfe: its case byte (0x00, the only case, a
 *   keyring), the authenticator hash (32 bytes), the key name (one length byte) and the optional
 *   prefix of the signature (its scheme tag and its first bytes, for signatures longer than 64
 *   bytes), encoded strictly as a byte 0x00 (absent) or 0xff (present).
 */
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  PrefixV2,
  payloadLength,
  signaturePrefixes,
} from '@tezos-x/octez.js-utils';
import { OperationContents, OperationSignature, NamedKeySignature } from '@tezos-x/octez.js-rpc';
import { InvalidSignatureError, ParameterValidationError } from '@tezos-x/octez.js-core';
import { decoders } from './decoder';
import { CODEC } from './constants';
import { OperationDecodingError, OperationEncodingError } from './errors';
import { Uint8ArrayConsumer } from './uint8array-consumer';
import { encodeUtf8ToHex, decodeUtf8, pad, toHexString } from './utils';

/** The tag of the element which carries the prefix of a plain signature longer than 64 bytes. */
export const SIGNATURE_PREFIX_TAG = 0xff;
/** The tag of the element which carries a named-key signature (`For_auth`). */
export const FOR_AUTH_PREFIX_TAG = 0xfe;
/** The byte which a named-key signature signs after the operation. */
export const FOR_AUTH_SUFFIX_TAG = 0xfe;
/** The case byte of a named-key signature by a key of a keyring (Vienna's only case). */
export const FOR_AUTH_KEYRING_CASE = 0x00;
/** The size of an authenticator hash: Vienna keeps the whole 32-byte Blake2b hash. */
export const AUTHENTICATOR_HASH_SIZE = 32;
/** The maximal length of the key name of a named-key signature, in binary (one length byte). */
export const FOR_AUTH_KEY_NAME_MAX_BYTES = 255;
/** The size of the signature suffix of a signed operation. */
export const SIGNATURE_SUFFIX_SIZE = 64;

// The schemes whose signatures are longer than 64 bytes: their tag in the signature prefix, as
// Vienna's `Signature.prefix_encoding` (3 BLS, 4 ML-DSA-44, 5 SLH-DSA-SHA2-128s).
const prefixTags: [PrefixV2, number][] = [
  [PrefixV2.BLS12_381Signature, 3],
  [PrefixV2.MLDSA44Signature, 4],
  [PrefixV2.SLHDSASignature, 5],
  [PrefixV2.FAESTSignature, 6],
];

const managerKinds = new Set<string>([
  'reveal',
  'transaction',
  'origination',
  'delegation',
  'register_global_constant',
  'set_deposits_limit',
  'increase_paid_storage',
  'update_consensus_key',
  'update_companion_key',
  'transfer_ticket',
  'smart_rollup_originate',
  'smart_rollup_add_messages',
  'smart_rollup_cement',
  'smart_rollup_publish',
  'smart_rollup_refute',
  'smart_rollup_timeout',
  'smart_rollup_execute_outbox_message',
  'smart_rollup_recover_bond',
  'dal_publish_commitment',
  'init_account',
  'set_rescue_key',
]);

// The operations of accounts which a named-key signature signs: manager operations (a batch) and
// a single ballot or proposals.
const votingKinds = new Set<string>(['ballot', 'proposals']);

/** The parameters of the bytes which a named-key signature signs after the operation. */
export interface ForAuthSignedSuffixParams {
  /** The chain on which the operation is valid (Base58Check, Net...). */
  chainId: string;
  /**
   * The authenticator hash of the account (32 bytes in hexadecimal); for the batch which creates
   * a tza account, the hash of the keyring it commits to.
   */
  authenticatorHash?: string;
  /** The name of the key of the keyring which signs. */
  keyName: string;
}

const isHex = (value: string, bytes?: number) =>
  typeof value === 'string' &&
  /^([0-9a-fA-F]{2})*$/.test(value) &&
  (bytes === undefined || value.length === bytes * 2);

function checkAuthenticatorHash(hash: string | undefined): asserts hash is string {
  if (hash === undefined || !isHex(hash, AUTHENTICATOR_HASH_SIZE)) {
    throw new OperationEncodingError(
      `Invalid authenticator hash "${hash}": expected ${AUTHENTICATOR_HASH_SIZE} bytes in hexadecimal`
    );
  }
}

function keyNameHex(keyName: string): string {
  if (typeof keyName !== 'string' || keyName.length === 0) {
    throw new OperationEncodingError('The key name of a named-key signature cannot be empty');
  }
  const hex = encodeUtf8ToHex(keyName);
  if (hex.length / 2 > FOR_AUTH_KEY_NAME_MAX_BYTES) {
    throw new OperationEncodingError(
      `The key name of a named-key signature is at most ${FOR_AUTH_KEY_NAME_MAX_BYTES} bytes long`
    );
  }
  return hex;
}

/**
 * The bytes which a named-key signature signs after the forged operation, as Vienna's
 * `Operation_repr.for_auth_signed_suffix`: the byte 0xfe, the case byte 0x00, the chain
 * identifier (4 bytes), the authenticator hash (32 bytes) and the key name with a 4-byte length.
 * The signed message is then the generic operation watermark (0x03, for manager and voting
 * operations alike), the forged operation, and these bytes.
 * @returns the bytes in hexadecimal
 */
export function forAuthSignedSuffix({
  chainId,
  authenticatorHash,
  keyName,
}: ForAuthSignedSuffixParams): string {
  checkAuthenticatorHash(authenticatorHash);
  const chain = (() => {
    try {
      return b58DecodeAndCheckPrefix(chainId, [PrefixV2.ChainID], true);
    } catch {
      throw new OperationEncodingError(`Invalid chain id "${chainId}"`);
    }
  })();
  const name = keyNameHex(keyName);
  return (
    pad(FOR_AUTH_SUFFIX_TAG, 2) +
    pad(FOR_AUTH_KEYRING_CASE, 2) +
    toHexString(chain) +
    authenticatorHash.toLowerCase() +
    pad(name.length / 2, 8) +
    name
  );
}

interface SplitSignature {
  prefix?: string; // the scheme tag and the first bytes, in hexadecimal
  suffix: string; // the last 64 bytes, in hexadecimal
}

function splitSignature(signature: string): SplitSignature {
  const [data, pre] = (() => {
    try {
      return b58DecodeAndCheckPrefix(signature, signaturePrefixes);
    } catch (err: unknown) {
      if (err instanceof ParameterValidationError) {
        throw new InvalidSignatureError(signature, err.result);
      }
      throw err;
    }
  })();
  const hex = toHexString(data);
  const tag = prefixTags.find(([p]) => p === pre)?.[1];
  if (tag === undefined) {
    return { suffix: hex };
  }
  const cut = hex.length - SIGNATURE_SUFFIX_SIZE * 2;
  return { prefix: pad(tag, 2) + hex.slice(0, cut), suffix: hex.slice(cut) };
}

const isNamedKeySignature = (signature: OperationSignature): signature is NamedKeySignature =>
  typeof signature === 'object' && signature !== null;

/**
 * The bytes which follow the contents of an operation signed by `signature`: the signature
 * prefix element if any (tag 0xff for a long plain signature, tag 0xfe for a named-key
 * signature), then the last 64 bytes of the signature.
 * @returns the bytes in hexadecimal
 */
export function encodeOperationSignature(signature: OperationSignature): string {
  if (!isNamedKeySignature(signature)) {
    const { prefix, suffix } = splitSignature(signature);
    return (prefix === undefined ? '' : pad(SIGNATURE_PREFIX_TAG, 2) + prefix) + suffix;
  }
  const { authenticator_hash, key_name, signature: inner } = signature;
  checkAuthenticatorHash(authenticator_hash);
  const name = keyNameHex(key_name);
  const { prefix, suffix } = splitSignature(inner);
  return (
    pad(FOR_AUTH_PREFIX_TAG, 2) +
    pad(FOR_AUTH_KEYRING_CASE, 2) +
    authenticator_hash.toLowerCase() +
    pad(name.length / 2, 2) +
    name +
    (prefix === undefined ? '00' : 'ff' + prefix) +
    suffix
  );
}

/**
 * Forges a signed operation: the forged (unsigned) operation followed by its signature, as Octez.
 * A named-key signature only signs manager operations and voting operations (a ballot or
 * proposals).
 * @param forged the forged operation (branch and contents), in hexadecimal
 * @param signature a Base58Check signature, or a named-key signature
 * @param contents the contents of the operation, to check that a named-key signature only signs
 * the operations of accounts
 */
export function forgeSignedOperation(
  forged: string,
  signature: OperationSignature,
  contents?: OperationContents[]
): string {
  if (isNamedKeySignature(signature) && contents !== undefined) {
    if (!onlyAccountOperations(contents.map((c) => c.kind))) {
      throw new OperationEncodingError(NAMED_KEY_SIGNATURE_OF_NON_MANAGER);
    }
  }
  return forged + encodeOperationSignature(signature);
}

const NAMED_KEY_SIGNATURE_OF_NON_MANAGER =
  'A named-key signature only signs manager and voting operations.';

// As Octez: a batch of manager operations, or a single manager or voting operation.
const onlyAccountOperations = (kinds: string[]) =>
  (kinds.length > 0 && kinds.every((kind) => managerKinds.has(kind))) ||
  (kinds.length === 1 && votingKinds.has(kinds[0]));

// The signature prefix of a long signature, after its element tag (0xff) or the presence byte of
// a named-key signature prefix.
function decodeSignaturePrefix(value: Uint8ArrayConsumer): [PrefixV2, string] {
  const tag = value.consume(1)[0];
  const pre = prefixTags.find(([, t]) => t === tag)?.[0];
  if (pre === undefined) {
    throw new OperationDecodingError(`Unknown signature prefix tag: ${tag}`);
  }
  return [pre, toHexString(value.consume(payloadLength[pre] - SIGNATURE_SUFFIX_SIZE))];
}

function decodeStrictOption(value: Uint8ArrayConsumer, name: string): boolean {
  const presence = value.consume(1)[0];
  if (presence === 0x00) return false;
  if (presence === 0xff) return true;
  throw new OperationDecodingError(`Invalid presence byte ${presence} of the ${name}`);
}

/** A signed operation, as parsed from its binary form. */
export interface ParsedSignedOperation {
  branch: string;
  contents: OperationContents[];
  /** Absent if the signature is zero (an unsigned operation). */
  signature?: OperationSignature;
}

/**
 * Parses a signed operation (branch, contents and signature), as Octez. Its signature is a
 * Base58Check signature (generic `sig...` for a 64-byte signature, as Octez), or a named-key
 * signature.
 * @param hex the signed operation, in hexadecimal
 */
export function parseSignedOperation(hex: string): ParsedSignedOperation {
  const value = Uint8ArrayConsumer.fromHexString(hex);
  const branch = decoders[CODEC.BRANCH](value) as string;
  const contents: OperationContents[] = [];
  let element: { pre?: [PrefixV2, string]; forAuth?: Omit<NamedKeySignature, 'signature'> } = {};
  let sawElement = false;
  while (value.length() > SIGNATURE_SUFFIX_SIZE) {
    if (sawElement) {
      throw new OperationDecodingError('Signature prefix must appear last');
    }
    const tag = value.get(0);
    if (tag === SIGNATURE_PREFIX_TAG) {
      value.consume(1);
      element = { pre: decodeSignaturePrefix(value) };
      sawElement = true;
    } else if (tag === FOR_AUTH_PREFIX_TAG) {
      value.consume(1);
      const kase = value.consume(1)[0];
      if (kase !== FOR_AUTH_KEYRING_CASE) {
        throw new OperationDecodingError(`Unknown case ${kase} of a named-key signature`);
      }
      const authenticatorHash = toHexString(value.consume(AUTHENTICATOR_HASH_SIZE));
      const nameLength = value.consume(1)[0];
      const keyName = decodeUtf8(value.consume(nameLength));
      const hasPrefix = decodeStrictOption(value, 'signature prefix');
      element = {
        forAuth: { authenticator_hash: authenticatorHash, key_name: keyName },
        pre: hasPrefix ? decodeSignaturePrefix(value) : undefined,
      };
      sawElement = true;
    } else {
      contents.push(decoders[CODEC.OPERATION](value) as OperationContents);
    }
  }
  if (contents.length === 0) {
    throw new OperationDecodingError('Operation lists should not be empty.');
  }
  if (value.length() !== SIGNATURE_SUFFIX_SIZE) {
    throw new OperationDecodingError('Invalid signature suffix');
  }
  const suffix = toHexString(value.consume(SIGNATURE_SUFFIX_SIZE));
  if (element.forAuth !== undefined && !onlyAccountOperations(contents.map((c) => c.kind))) {
    throw new OperationDecodingError(NAMED_KEY_SIGNATURE_OF_NON_MANAGER);
  }
  const plain =
    element.pre === undefined
      ? b58Encode(suffix, PrefixV2.GenericSignature)
      : b58Encode(element.pre[1] + suffix, element.pre[0]);
  let signature: OperationSignature | undefined;
  if (element.forAuth !== undefined) {
    signature = { ...element.forAuth, signature: plain };
  } else if (element.pre !== undefined || /[^0]/.test(suffix)) {
    signature = plain;
  }
  return { branch, contents, ...(signature === undefined ? {} : { signature }) };
}
