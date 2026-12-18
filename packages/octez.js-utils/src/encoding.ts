/**
 * @packageDocumentation
 * @module @tezos-x/octez.js-utils
 */

/*
 * Some code in this file is originally from sotez and eztz
 * Copyright (c) 2018 Andrew Kishino
 * Copyright (c) 2017 Stephen Andrews
 */

import { Buffer } from 'buffer';
import { PrefixV2, prefixV2, payloadLength } from './constants';
import { SLHDSA_SHA2_128S, slhdsaSignaturePrefixes } from './slhdsa';
import { blake2b } from '@noble/hashes/blake2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import bs58check from 'bs58check';
import BigNumberJs from 'bignumber.js';
type BigNumber = InstanceType<typeof BigNumberJs>;
const BigNumber = BigNumberJs;
import {
  InvalidAddressError,
  InvalidHexStringError,
  InvalidKeyError,
  InvalidPublicKeyError,
  ParameterValidationError,
  ValidationResult,
} from '@tezos-x/octez.js-core';

/**
 * list of prefixes that can be used to decode an address
 */
export const addressPrefixes = [
  PrefixV2.P256PublicKeyHash,
  PrefixV2.Secp256k1PublicKeyHash,
  PrefixV2.Ed25519PublicKeyHash,
  PrefixV2.BLS12_381PublicKeyHash,
  PrefixV2.MLDSA44PublicKeyHash,
  PrefixV2.SLHDSAPublicKeyHash,
  PrefixV2.BLS48_581PublicKeyHash,
  PrefixV2.TzaAccountHash,
  PrefixV2.ContractHash,
  PrefixV2.SmartRollupHash,
  // PrefixV2.ZkRollupHash,
];

/**
 * list of prefixes that can be used to decode a public key
 */
export const publicKeyPrefixes = [
  PrefixV2.P256PublicKey,
  PrefixV2.Secp256k1PublicKey,
  PrefixV2.Ed25519PublicKey,
  PrefixV2.BLS12_381PublicKey,
  PrefixV2.MLDSA44PublicKey,
  PrefixV2.BLS48_581PublicKey,
  PrefixV2.SLHDSAPublicKey,
];

/**
 * list of prefixes that can be used to decode a public key hash
 */
export const publicKeyHashPrefixes = [
  PrefixV2.P256PublicKeyHash,
  PrefixV2.Secp256k1PublicKeyHash,
  PrefixV2.Ed25519PublicKeyHash,
  PrefixV2.BLS12_381PublicKeyHash,
  PrefixV2.MLDSA44PublicKeyHash,
  PrefixV2.SLHDSAPublicKeyHash,
  PrefixV2.BLS48_581PublicKeyHash,
];

/**
 * list of prefixes that can be used to decode an account hash: the source of a manager
 * operation, or the address of a user account (a public key hash, or a tza account hash).
 * As in Octez, the hashes of BLS48-581 (tz7) and SLH-DSA (tz6) keys decode, although Vienna
 * refuses to credit such accounts (tz7 accounts wait for the `tz7_account_enable` constant): SLH-DSA
 * keys only live in the keyrings of stateful accounts, BLS48-581 keys there and as consensus keys.
 */
export const accountHashPrefixes = [...publicKeyHashPrefixes, PrefixV2.TzaAccountHash];

/**
 * list of prefixes that can be used to decode a signature
 */
export const signaturePrefixes = [
  PrefixV2.P256Signature,
  PrefixV2.Secp256k1Signature,
  PrefixV2.Ed25519Signature,
  PrefixV2.BLS12_381Signature,
  PrefixV2.MLDSA44Signature,
  PrefixV2.BLS48_581Signature,
  ...Object.values(slhdsaSignaturePrefixes),
  PrefixV2.GenericSignature,
];

/**
 * The Base58Check encodings which are cut in several parts (see {@link b58Encode}): SLH-DSA
 * signatures (7856 bytes) are too long to be decoded cheaply in one piece.
 */
const multipartChunkLength: Partial<Record<PrefixV2, number>> = {
  ...Object.fromEntries(Object.values(slhdsaSignaturePrefixes).map((p) => [p, 1024])),
};

/**
 * The separator of the parts of a multipart Base58Check encoding.
 */
export const MULTIPART_SEPARATOR = '.';

// The checksum of a whole multipart value (its prefix and payload), as Base58Check computes it:
// the first four bytes of its double SHA-256.
function wholeValueChecksum(value: Uint8Array): Uint8Array {
  return sha256(sha256(value)).slice(0, 4);
}

function multipartChunkSizes(pre: PrefixV2, chunkLength: number): number[] {
  const sizes: number[] = [];
  // The prefix, the payload and the checksum of the whole value (see b58Encode).
  let remaining = prefixV2[pre].length + payloadLength[pre] + 4;
  while (remaining > 0) {
    const size = Math.min(chunkLength, remaining);
    sizes.push(size);
    remaining -= size;
  }
  return sizes;
}

// Decodes a multipart Base58Check string: each part is Base58Check, and the concatenation of the
// decoded parts is a prefix and its payload, cut in parts of the chunk length of the prefix.
function b58DecodeMultipart(src: string): [Uint8Array, PrefixV2] {
  const parts = src.split(MULTIPART_SEPARATOR);
  for (const [p, chunkLength] of Object.entries(multipartChunkLength) as [PrefixV2, number][]) {
    const sizes = multipartChunkSizes(p, chunkLength);
    if (parts.length !== sizes.length) continue;
    const maxPartLength = Math.ceil(((chunkLength + 4) * Math.log(256)) / Math.log(58));
    const chunks: Uint8Array[] = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].length > maxPartLength) {
        throw new ParameterValidationError(ValidationResult.INVALID_LENGTH);
      }
      const chunk = b58CheckDecode(parts[i]);
      if (chunk.length !== sizes[i]) {
        throw new ParameterValidationError(ValidationResult.INVALID_LENGTH);
      }
      chunks.push(chunk);
    }
    const buf = new Uint8Array(sizes.reduce((a, b) => a + b, 0));
    let offset = 0;
    for (const chunk of chunks) {
      buf.set(chunk, offset);
      offset += chunk.length;
    }
    const pre = prefixV2[p];
    const value = buf.slice(0, buf.length - 4);
    if (!wholeValueChecksum(value).every((v, i) => v === buf[value.length + i])) {
      throw new ParameterValidationError(ValidationResult.INVALID_CHECKSUM);
    }
    if (value.slice(0, pre.length).every((v, i) => v == pre[i])) {
      return [value.slice(pre.length), p];
    }
  }
  throw new ParameterValidationError(ValidationResult.NO_PREFIX_MATCHED);
}

function b58CheckDecode(src: string): Uint8Array {
  try {
    return bs58check.decode(src);
  } catch (err: unknown) {
    if (err instanceof Error) {
      if (err.message.includes('checksum')) {
        throw new ParameterValidationError(ValidationResult.INVALID_CHECKSUM);
      } else {
        throw new ParameterValidationError(ValidationResult.INVALID_ENCODING);
      }
    } else {
      throw err;
    }
  }
}

// Use all known single-part prefixes so a valid but disallowed identifier still reports
// PREFIX_NOT_ALLOWED. Multipart encodings are bounded part by part.
const maxPrefixedBase58Length = Math.max(
  ...Object.values(PrefixV2)
    .filter((p) => multipartChunkLength[p] === undefined)
    .map((p) =>
      Math.ceil(((prefixV2[p].length + payloadLength[p] + 4) * Math.log(256)) / Math.log(58))
    )
);
const maxMultipartBase58Length = Math.max(
  ...(Object.entries(multipartChunkLength) as [PrefixV2, number][]).map(([p, chunkLength]) => {
    const parts = multipartChunkSizes(p, chunkLength).length;
    return parts * Math.ceil(((chunkLength + 4) * Math.log(256)) / Math.log(58)) + parts - 1;
  })
);

/**
 * Decodes Base58 string, looks for known prefix and strips it
 * @param src Base58 string
 * @returns Payload and prefix
 * @example b58DecodeAndCheckPrefix('tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM') // returns [Uint8Array, PrefixV2.Ed25519PublicKeyHash]
 * @example b58DecodeAndCheckPrefix('tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM', [PrefixV2.Ed25519PublicKeyHash]) // returns [Uint8Array, PrefixV2.Ed25519PublicKeyHash]
 * @example b58DecodeAndCheckPrefix('tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM', [PrefixV2.Ed25519PublicKeyHash], true) // returns Uint8Array
 */
export function b58DecodeAndCheckPrefix<T extends readonly PrefixV2[]>(
  src: string,
  allowed?: T
): [Uint8Array, T[number]];
export function b58DecodeAndCheckPrefix<T extends readonly PrefixV2[]>(
  src: string,
  allowed: T,
  payloadOnly: false
): [Uint8Array, T[number]];
export function b58DecodeAndCheckPrefix<T extends readonly PrefixV2[]>(
  src: string,
  allowed: T,
  payloadOnly: true
): Uint8Array;
export function b58DecodeAndCheckPrefix<T extends readonly PrefixV2[]>(
  src: string,
  allowed?: T,
  payloadOnly?: boolean
): [Uint8Array, T[number]] | Uint8Array {
  if (typeof src === 'string' && src.includes(MULTIPART_SEPARATOR)) {
    if (src.length > maxMultipartBase58Length) {
      throw new ParameterValidationError(ValidationResult.INVALID_LENGTH);
    }
    const [payload, p] = b58DecodeMultipart(src);
    if (allowed !== undefined && allowed.indexOf(p) < 0) {
      throw new ParameterValidationError(ValidationResult.PREFIX_NOT_ALLOWED);
    }
    return payloadOnly ? payload : [payload, p];
  }
  if (typeof src === 'string' && src.length > maxPrefixedBase58Length) {
    throw new ParameterValidationError(ValidationResult.INVALID_LENGTH);
  }
  const buf = b58CheckDecode(src);

  let key: keyof typeof PrefixV2;
  for (key in PrefixV2) {
    const p = PrefixV2[key];
    const pre = prefixV2[p];
    if (
      multipartChunkLength[p] === undefined &&
      buf.length === pre.length + payloadLength[p] &&
      buf.slice(0, pre.length).every((v, i) => v == pre[i])
    ) {
      if (allowed !== undefined && allowed.indexOf(p) < 0) {
        throw new ParameterValidationError(ValidationResult.PREFIX_NOT_ALLOWED);
      }
      if (payloadOnly) {
        return buf.slice(pre.length);
      } else {
        return [buf.slice(pre.length), p];
      }
    }
  }
  throw new ParameterValidationError(ValidationResult.NO_PREFIX_MATCHED);
}

/**
 * Decode a Base58 public key and return its binary representation
 * @param value Value to decode
 * @param fmt optional format of the decoded return value, 'hex' or 'array'
 * @returns string or Uint8Array of bytes
 * @example b58DecodePublicKey('edpkuNjKKT48xBoT5asPrWdmuM1Yw8D93MwgFgVvtca8jb5pstzaCh') // return '0060842d4ba23a9940ef5dcf4404fdaa430cfaaccb5029fad06cb5ea894e4562ae'
 */
export function b58DecodePublicKey(value: string, fmt?: 'hex'): string;
export function b58DecodePublicKey(value: string, fmt: 'array'): Uint8Array;
export function b58DecodePublicKey(value: string, fmt?: 'hex' | 'array'): Uint8Array | string {
  const [data, pre] = b58DecodeAndCheckPrefix(value, publicKeyPrefixes);
  let tag: number;
  switch (pre) {
    case PrefixV2.Ed25519PublicKey:
      tag = 0;
      break;
    case PrefixV2.Secp256k1PublicKey:
      tag = 1;
      break;
    case PrefixV2.P256PublicKey:
      tag = 2;
      break;
    case PrefixV2.BLS12_381PublicKey:
      tag = 3;
      break;
    case PrefixV2.MLDSA44PublicKey:
      tag = 4;
      break;
    case PrefixV2.BLS48_581PublicKey:
      tag = 7;
      break;
    case PrefixV2.SLHDSAPublicKey:
      tag = 5;
      break;
    default:
      throw new InvalidKeyError(ValidationResult.NO_PREFIX_MATCHED);
  }
  const buf = new Uint8Array(data.length + 1);
  buf[0] = tag;
  buf.set(data, 1);
  if (fmt !== undefined && fmt === 'array') {
    return buf;
  } else {
    return buf2hex(buf);
  }
}

/**
 * Decode a Base58 public key hash and return its binary representation
 * @param value Value to decode
 * @param fmt optional format of the decoded return value, 'hex' or 'array'
 * @returns string or Uint8Array of bytes
 * @example b58DecodePublicKeyHash('tz2MVED1t9Jery77Bwm1m5YhUx8Wp5KWWRQe') // return '0001907d6a7e9f084df840d6e67ffa8db5464f87d4d1'
 */
export function b58DecodePublicKeyHash(value: string, fmt?: 'hex'): string;
export function b58DecodePublicKeyHash(value: string, fmt: 'array'): Uint8Array;
export function b58DecodePublicKeyHash(value: string, fmt?: 'hex' | 'array'): Uint8Array | string {
  const [data, pre] = b58DecodeAndCheckPrefix(value, publicKeyHashPrefixes);
  const buf = new Uint8Array(21);
  let tag: number;
  switch (pre) {
    case PrefixV2.Ed25519PublicKeyHash:
      tag = 0;
      break;
    case PrefixV2.Secp256k1PublicKeyHash:
      tag = 1;
      break;
    case PrefixV2.P256PublicKeyHash:
      tag = 2;
      break;
    case PrefixV2.BLS12_381PublicKeyHash:
      tag = 3;
      break;
    case PrefixV2.MLDSA44PublicKeyHash:
      tag = 4;
      break;
    case PrefixV2.BLS48_581PublicKeyHash:
      tag = 7;
      break;
    case PrefixV2.SLHDSAPublicKeyHash:
      tag = 5;
      break;
    default:
      throw new InvalidAddressError(value, ValidationResult.NO_PREFIX_MATCHED);
  }
  buf[0] = tag;
  buf.set(data, 1);
  if (fmt !== undefined && fmt === 'array') {
    return buf;
  } else {
    return buf2hex(buf);
  }
}

/**
 * The binary tag of a tza account hash. The other account hashes are public key hashes, with the
 * tags of public key hashes (0 to 4).
 */
export const ACCOUNT_HASH_TZA_TAG = 0xff;

/**
 * Decode a Base58 account hash (a user account: a public key hash, or a tza account hash) and
 * return its binary representation: a tag (that of the public key hash, or 0xff for tza) and 20
 * bytes. This is the binary form of the source of a manager operation.
 * @param value Value to decode
 * @param fmt optional format of the decoded return value, 'hex' or 'array'
 * @returns string or Uint8Array of bytes
 * @example b58DecodeAccountHash('tzaKpDx5MefxVr6vp3tLsAQGfppJYSfxUd3L') // return 'ff050e4eafb7773cf01d06a0c1c97007b217df9f4f'
 */
export function b58DecodeAccountHash(value: string, fmt?: 'hex'): string;
export function b58DecodeAccountHash(value: string, fmt: 'array'): Uint8Array;
export function b58DecodeAccountHash(value: string, fmt?: 'hex' | 'array'): Uint8Array | string {
  const [data, pre] = b58DecodeAndCheckPrefix(value, accountHashPrefixes);
  if (pre !== PrefixV2.TzaAccountHash) {
    return fmt === 'array' ? b58DecodePublicKeyHash(value, 'array') : b58DecodePublicKeyHash(value);
  }
  const buf = new Uint8Array(21);
  buf[0] = ACCOUNT_HASH_TZA_TAG;
  buf.set(data, 1);
  return fmt === 'array' ? buf : buf2hex(buf);
}

/**
 * Decode a Base58 string and assert tz4 type
 * @param value a bls address(tz4) to decode
 * @param fmt optional format of the decoded return value, 'hex' or 'array'
 * @returns string or Uint8Array of bytes
 * @example b58DecodeBlsAddress('tz4QyWfEiv56CVDATV3DT3CDVhPaMKif2Ce8') // return 'af2dc3c40667abc0e89c0ef40171d22aed08d5eb'
 */
export function b58DecodeBlsAddress(value: string, fmt?: 'hex'): string;
export function b58DecodeBlsAddress(value: string, fmt: 'array'): Uint8Array;
export function b58DecodeBlsAddress(value: string, fmt?: 'hex' | 'array'): Uint8Array | string {
  const [buf, pre] = b58DecodeAndCheckPrefix(value);
  if (pre !== PrefixV2.BLS12_381PublicKeyHash) {
    throw new InvalidKeyError(ValidationResult.NO_PREFIX_MATCHED);
  }
  if (fmt !== undefined && fmt === 'array') {
    return buf;
  } else {
    return buf2hex(buf);
  }
}

/**
 * Decode a Base58 contract ID and return its binary representation
 * @param value Value to decode
 * @param fmt optional format of the decoded return value, 'hex' or 'array'
 * @returns string or Uint8Array of bytes
 * @example b58DecodeAddress('tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM') // return '0000e96b9f8b19af9c7ffa0c0480e1977b295850961f'
 */
export function b58DecodeAddress(value: string, fmt?: 'hex'): string;
export function b58DecodeAddress(value: string, fmt: 'array'): Uint8Array;
export function b58DecodeAddress(value: string, fmt?: 'hex' | 'array'): Uint8Array | string {
  const i = value.indexOf('%');
  if (i >= 0) {
    value = value.slice(0, i);
  }
  const [data, pre] = b58DecodeAndCheckPrefix(value, addressPrefixes);
  const buf = new Uint8Array(22);
  if (
    pre === PrefixV2.ContractHash ||
    pre === PrefixV2.SmartRollupHash ||
    pre === PrefixV2.ZkRollupHash
  ) {
    let tag: number;
    switch (pre) {
      case PrefixV2.ContractHash:
        tag = 1;
        break;
      case PrefixV2.SmartRollupHash:
        tag = 3;
        break;
      case PrefixV2.ZkRollupHash:
        tag = 4;
        break;
    }
    buf[0] = tag;
    buf.set(data, 1);
  } else {
    let tag: number;
    switch (pre) {
      case PrefixV2.Ed25519PublicKeyHash:
        tag = 0;
        break;
      case PrefixV2.Secp256k1PublicKeyHash:
        tag = 1;
        break;
      case PrefixV2.P256PublicKeyHash:
        tag = 2;
        break;
      case PrefixV2.BLS12_381PublicKeyHash:
        tag = 3;
        break;
      case PrefixV2.MLDSA44PublicKeyHash:
        tag = 4;
        break;
      case PrefixV2.BLS48_581PublicKeyHash:
        tag = 7;
        break;
      case PrefixV2.SLHDSAPublicKeyHash:
        tag = 5;
        break;
      case PrefixV2.TzaAccountHash:
        tag = ACCOUNT_HASH_TZA_TAG;
        break;
      default:
        throw new InvalidAddressError(value, ValidationResult.NO_PREFIX_MATCHED);
    }
    buf[0] = 0;
    buf[1] = tag;
    buf.set(data, 2);
  }
  if (fmt !== undefined && fmt === 'array') {
    return buf;
  } else {
    return buf2hex(buf);
  }
}

/**
 * Derives an implicit Tezos address from a Base58Check public key.
 * Supports Ed25519, secp256k1, P-256, BLS12-381 and ML-DSA-44 keys.
 * Also exported as getPublicKeyHashFromPublicKey.
 * @param publicKey Base58Check-encoded public key
 * @returns The corresponding tz1, tz2, tz3, tz4 or tz5 address
 * @example
 * getPkhfromPk('edpku61nGAwkeoA7PQJEFWmrVP1eWrSTVoHgCaF2isjWqDeGdux37k')
 * // 'tz1ipB38oB5F76HnbTRqWPLEnVtCgj6yf2nB'
 */
export function getPkhfromPk(publicKey: string): string {
  const [key, pre] = b58DecodeAndCheckPrefix(publicKey);
  let pkhPre: PrefixV2;
  switch (pre) {
    case PrefixV2.P256PublicKey:
      pkhPre = PrefixV2.P256PublicKeyHash;
      break;
    case PrefixV2.Secp256k1PublicKey:
      pkhPre = PrefixV2.Secp256k1PublicKeyHash;
      break;
    case PrefixV2.Ed25519PublicKey:
      pkhPre = PrefixV2.Ed25519PublicKeyHash;
      break;
    case PrefixV2.BLS12_381PublicKey:
      pkhPre = PrefixV2.BLS12_381PublicKeyHash;
      break;
    case PrefixV2.MLDSA44PublicKey:
      pkhPre = PrefixV2.MLDSA44PublicKeyHash;
      break;
    case PrefixV2.BLS48_581PublicKey:
      pkhPre = PrefixV2.BLS48_581PublicKeyHash;
      break;
    case PrefixV2.SLHDSAPublicKey:
      pkhPre = PrefixV2.SLHDSAPublicKeyHash;
      break;
    default:
      throw new InvalidPublicKeyError(publicKey, ValidationResult.NO_PREFIX_MATCHED);
  }
  const hashed = blake2b(key, { dkLen: 20 });
  return b58Encode(hashed, pkhPre);
}

/**
 * Add the prefix to a hex string or Uint8Array and Base58 encode it
 * @param value Value to Base58 encode
 * @param pre prefix ID to append to the encoded string
 * @example b58Encode('e96b9f8b19af9c7ffa0c0480e1977b295850961f', PrefixV2.Ed25519PublicKeyHash) // returns 'tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM'
 */
export function b58Encode(value: string | Uint8Array, pre: PrefixV2): string {
  const data = typeof value === 'string' ? hex2buf(value) : value;
  const p = prefixV2[pre];
  const n = new Uint8Array(p.length + data.length);
  n.set(p);
  n.set(data, p.length);
  const chunkLength = multipartChunkLength[pre];
  if (chunkLength === undefined) {
    return bs58check.encode(n);
  }
  // Multipart Base58Check, as Octez: the checksum of the whole value is appended to the prefix
  // and the payload, the result is cut in parts of the chunk length, each part is Base58Check
  // encoded, and the parts are joined with '.'. The checksum binds the parts together, since the
  // checksum of a part does not cover its position.
  const whole = new Uint8Array(n.length + 4);
  whole.set(n);
  whole.set(wholeValueChecksum(n), n.length);
  const parts: string[] = [];
  for (let offset = 0; offset < whole.length; offset += chunkLength) {
    parts.push(bs58check.encode(whole.slice(offset, offset + chunkLength)));
  }
  return parts.join(MULTIPART_SEPARATOR);
}

/**
 * Parse binary public key and return Base58 representation
 * @param value Binary key data
 * @returns return prefixed public key
 * @example encodeKey('02033aba7da4a2e7b5dd9f074555c118829aff16213ea1b65859686bd5fcfeaf3616') // return 'p2pk66xmhjiN7LpfrDGFwpxPtJxkLtPjQ6HUxJbKmRbxSR7RMpamDwi'
 */
export function encodeKey(value: string | Uint8Array): string {
  let buf: Uint8Array;
  if (typeof value === 'string') {
    buf = hex2buf(value);
  } else {
    buf = value;
  }

  let pre: PrefixV2;
  switch (buf[0]) {
    case 0:
      pre = PrefixV2.Ed25519PublicKey;
      break;
    case 1:
      pre = PrefixV2.Secp256k1PublicKey;
      break;
    case 2:
      pre = PrefixV2.P256PublicKey;
      break;
    case 3:
      pre = PrefixV2.BLS12_381PublicKey;
      break;
    case 4:
      pre = PrefixV2.MLDSA44PublicKey;
      break;
    case 7:
      pre = PrefixV2.BLS48_581PublicKey;
      break;
    case 5: {
      // An SLH-DSA-SHA2-128s key: the FIPS 205 key behind the tag.
      if (buf.length < 1 + SLHDSA_SHA2_128S.publicKeySize) {
        throw new Error('invalid SLH-DSA public key');
      }
      return b58Encode(buf.slice(1, 1 + SLHDSA_SHA2_128S.publicKeySize), PrefixV2.SLHDSAPublicKey);
    }
    default:
      throw new Error('invalid address format');
  }
  return b58Encode(buf.slice(1), pre);
}

/**
 * Parse binary public key hash and return Base58 representation
 * @param value Key hash to parse
 * @returns return prefixed public key hash
 * @example encodeKeyHash('0001907d6a7e9f084df840d6e67ffa8db5464f87d4d1') // return 'tz2MVED1t9Jery77Bwm1m5YhUx8Wp5KWWRQe'
 */
export function encodeKeyHash(value: string | Uint8Array): string {
  let buf: Uint8Array;
  if (typeof value === 'string') {
    buf = hex2buf(value);
  } else {
    buf = value;
  }

  let pre: PrefixV2;
  switch (buf[0]) {
    case 0:
      pre = PrefixV2.Ed25519PublicKeyHash;
      break;
    case 1:
      pre = PrefixV2.Secp256k1PublicKeyHash;
      break;
    case 2:
      pre = PrefixV2.P256PublicKeyHash;
      break;
    case 3:
      pre = PrefixV2.BLS12_381PublicKeyHash;
      break;
    case 4:
      pre = PrefixV2.MLDSA44PublicKeyHash;
      break;
    case 7:
      pre = PrefixV2.BLS48_581PublicKeyHash;
      break;
    case 5:
      pre = PrefixV2.SLHDSAPublicKeyHash;
      break;
    default:
      throw new Error('invalid address format');
  }
  return b58Encode(buf.slice(1, 21), pre);
}

/**
 * Parse a binary account hash (a public key hash, or a tza account hash of tag 0xff) and return
 * its Base58 representation
 * @param value Account hash to parse
 * @returns return prefixed account hash
 * @example encodeAccountHash('ff050e4eafb7773cf01d06a0c1c97007b217df9f4f') // return 'tzaKpDx5MefxVr6vp3tLsAQGfppJYSfxUd3L'
 */
export function encodeAccountHash(value: string | Uint8Array): string {
  const buf = typeof value === 'string' ? hex2buf(value) : value;
  if (buf[0] === ACCOUNT_HASH_TZA_TAG) {
    return b58Encode(buf.slice(1, 21), PrefixV2.TzaAccountHash);
  }
  return encodeKeyHash(buf);
}

/**
 * Parse binary Contract ID and return Base58 representation
 * @param value Address to parse (tz1, tz2, tz3, KT1, or sr1).
 * @example encodeAddress('0000e96b9f8b19af9c7ffa0c0480e1977b295850961f') // return 'tz1gvF4cD2dDtqitL3ZTraggSR1Mju2BKFEM'
 */
export function encodeAddress(value: string | Uint8Array): string {
  let buf: Uint8Array;
  if (typeof value === 'string') {
    buf = hex2buf(value);
  } else {
    buf = value;
  }

  switch (buf[0]) {
    case 0: // implicit
      return encodeAccountHash(buf.slice(1));
    case 1: // contract hash
      return b58Encode(buf.slice(1, 21), PrefixV2.ContractHash);
    case 3: // smart rollup hash
      return b58Encode(buf.slice(1, 21), PrefixV2.SmartRollupHash);
    case 4: // zk rollup hash
      return b58Encode(buf.slice(1, 21), PrefixV2.ZkRollupHash);
    default:
      throw new Error('invalid address format');
  }
}

/**
 * Base58 encode an address without predefined prefix
 * @param value Address to base58 encode (tz4) hex dec
 * @returns return address
 * @example encodeBlsAddress('af2dc3c40667abc0e89c0ef40171d22aed08d5eb') // return 'tz4QyWfEiv56CVDATV3DT3CDVhPaMKif2Ce8'
 */
export function encodeBlsAddress(value: string) {
  return b58Encode(value, PrefixV2.BLS12_381PublicKeyHash);
}

/**
 * convert a fragment of Michelson code in hex string to an 'expr' prefix + base58 encoded BLAKE2b hash string
 * @param value a fragment of Michelson code in hex string
 * @returns return 'expr' prefix + base58 encoded BLAKE2b hash
 * @example encodeExpr('050a000000160000b2e19a9e74440d86c59f13dab8a18ff873e889ea') // return 'exprv6UsC1sN3Fk2XfgcJCL8NCerP5rCGy1PRESZAqr7L2JdzX55EN'
 */
export function encodeExpr(value: string): string {
  const blakeHash = blake2b(hex2buf(value), { dkLen: 32 });
  return b58Encode(blakeHash, PrefixV2.ScriptExpr);
}

/**
 * convert a signed operation in hex string to an 'op' prefix + base58 encoded BLAKE2b hash string
 * @param value signed operation in hex string
 * @returns return 'op' prefix + base58 encoded BLAKE2b hash
 * @example encodeOpHash('0f185d8a30061e8134c162dbb7a6c3ab8f5fdb153363ccd6149b49a33481156a6c00b2e19a9e74440d86c59f13dab8a18ff873e889eaa304ab05da13000001f1585a7384f36e45fb43dc37e8ce172bced3e05700ff0000000002002110c033f3a990c2e46a3d6054ecc2f74072aae7a34b5ac4d9ce9edc11c2410a97695682108951786f05b361da03b97245dc9897e1955e08b5b8d9e153b0bdeb0d') // return 'opapqvVXmebRTCFd2GQFydr4tJj3V5QocQuTmuhbatcHm4Seo2t'
 */
export function encodeOpHash(value: string) {
  const blakeHash = blake2b(hex2buf(value), { dkLen: 32 });
  return b58Encode(blakeHash, PrefixV2.OperationHash);
}

/**
 * Convert an hex string to a Uint8Array
 * @param hex Hex string to convert
 * @throws {@link ValueConversionError}
 */
export function hex2buf(hex: string): Uint8Array {
  hex = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (hex.length % 2 !== 0) {
    throw new InvalidHexStringError(hex, `Expecting even number of characters`);
  }
  if (!hex.match(/^([\da-f]{2})*$/gi)) {
    throw new InvalidHexStringError(
      hex,
      `Only characters 0-9, a-f and A-F are expected. Optionally, it can be prefixed with '0x'`
    );
  }
  const res = new Uint8Array(hex.length / 2);
  let j = 0;
  for (let i = 0; i < hex.length; i += 2) {
    const ss = hex.slice(i, i + 2);
    const x = parseInt(ss, 16);
    if (Number.isNaN(x)) {
      throw new InvalidHexStringError(
        hex,
        `Only characters 0-9, a-f and A-F are expected. Optionally, it can be prefixed with '0x'`
      );
    }
    res[j++] = x;
  }
  return res;
}

/**
 * Merge 2 buffers together
 * @param b1 First buffer
 * @param b2 Second buffer
 */
export function mergebuf(b1: Uint8Array, b2: Uint8Array): Uint8Array {
  const r = new Uint8Array(b1.length + b2.length);
  r.set(b1);
  r.set(b2, b1.length);
  return r;
}

/**
 * Flatten a michelson json representation to an array
 * @param s michelson json
 */
export function mic2arr(s: any): any {
  let ret: any = [];
  if (Object.prototype.hasOwnProperty.call(s, 'prim')) {
    if (s.prim === 'Pair') {
      ret.push(mic2arr(s.args[0]));
      ret = ret.concat(mic2arr(s.args[1]));
    } else if (s.prim === 'Elt') {
      ret = {
        key: mic2arr(s.args[0]),
        val: mic2arr(s.args[1]),
      };
    } else if (s.prim === 'True') {
      ret = true;
    } else if (s.prim === 'False') {
      ret = false;
    }
  } else if (Array.isArray(s)) {
    const sc = s.length;
    for (let i = 0; i < sc; i++) {
      const n = mic2arr(s[i]);
      if (typeof n.key !== 'undefined') {
        if (Array.isArray(ret)) {
          ret = {
            keys: [],
            vals: [],
          };
        }
        ret.keys.push(n.key);
        ret.vals.push(n.val);
      } else {
        ret.push(n);
      }
    }
  } else if (Object.prototype.hasOwnProperty.call(s, 'string')) {
    ret = s.string;
  } else if (Object.prototype.hasOwnProperty.call(s, 'int')) {
    ret = parseInt(s.int, 10);
  } else {
    ret = s;
  }
  return ret;
}

/**
 * Convert a Uint8Array to an hex string
 * @param bytes Uint8Array to convert
 */

export function buf2hex(bytes: ArrayLike<number>): string {
  return Array.from(bytes)
    .map((x) => ((x >> 4) & 0xf).toString(16) + (x & 0xf).toString(16))
    .join('');
}

/**
 * Convert a string to a byte string representation
 * @param str String to convert
 */
export function stringToBytes(str: string) {
  return buf2hex(new TextEncoder().encode(str));
}

/**
 * Convert byte string representation to string
 * @param hex byte string to convert
 */
export function bytesToString(hex: string): string {
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(hex2buf(hex));
}

/**
 * Convert hex string/UintArray/Buffer to bytes
 * @param hex String value to convert to bytes
 */
export function hex2Bytes(hex: string): Buffer {
  const hexDigits = stripHexPrefix(hex);
  if (!hexDigits.match(/^(0x)?([\da-f]{2})*$/gi)) {
    throw new InvalidHexStringError(
      hex,
      `Expecting even number of characters: 0-9, a-z, A-Z, optionally prefixed with 0x`
    );
  }
  return Buffer.from(hexDigits, 'hex');
}

/**
 * Converts a number or Bignumber to hexadecimal  string
 * @param val The value  that will be converted to a hexadecimal string value
 */
export function toHexBuf(val: number | BigNumber, bitLength = 8): Buffer {
  return Buffer.from(num2PaddedHex(val, bitLength), 'hex');
}
export function numToHexBuffer(val: number | BigNumber, bitLength = 8): Buffer {
  return Buffer.from(num2PaddedHex(val, bitLength), 'hex');
}

/**
 * Converts a number or BigNumber to a padded hexadecimal string
 * @param val The value that will be converted into a padded hexadecimal string value
 * @param bitLength The length of bits
 *
 */
export function num2PaddedHex(val: number | BigNumber, bitLength = 8): string {
  if (new BigNumber(val).isPositive()) {
    const nibbleLength: number = Math.ceil(bitLength / 4);
    const hex: string = val.toString(16);

    // check whether nibble (4 bits) length is higher or lower than the current hex string length
    let targetLength: number = hex.length >= nibbleLength ? hex.length : nibbleLength;

    // make sure the hex string target length is even
    targetLength = targetLength % 2 == 0 ? targetLength : targetLength + 1;

    return padHexWithZero(hex, targetLength);
  } else {
    const twosCompliment: BigNumber = new BigNumber(2)
      .pow(bitLength)
      .minus(new BigNumber(val).abs());
    return twosCompliment.toString(16);
  }
}

function padHexWithZero(hex: string, targetLength: number): string {
  const padString = '0';
  if (hex.length >= targetLength) {
    return hex;
  } else {
    const padLength = targetLength - hex.length;
    return padString.repeat(padLength) + hex;
  }
}

/**
 *
 * Strips the first 2 characters of a hex string (0x)
 *
 * @param hex string to strip prefix from
 */
export function stripHexPrefix(hex: string): string {
  return hex.startsWith('0x') ? hex.slice(2) : hex;
}

export function splitAddress(addr: string): [string, string | null] {
  const i = addr.indexOf('%');
  if (i >= 0) {
    return [addr.slice(0, i), addr.slice(i)];
  } else {
    return [addr, null];
  }
}

export function compareArrays(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const aa = i < a.length ? a[i] : 0;
  const bb = i < b.length ? b[i] : 0;
  return aa < bb ? -1 : aa > bb ? 1 : 0;
}
