import { blake2b } from '@noble/hashes/blake2.js';
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  compareArrays,
  InvalidPublicKeyError,
  mergebuf,
  PrefixV2,
  slhdsaParameterSetOfPublicKey,
  slhdsaPublicKeyPrefix,
  slhdsaPublicKeyPrefixes,
  SLHDSAParameterSet,
} from '@tezos-x/octez.js-utils';
import { PublicKey } from './key-interface';

/**
 * An SLH-DSA public key (SLpk1..., SLpk3..., SLpk5...): the tag of its parameter set followed by
 * the FIPS 205 key. SLH-DSA keys live in the keyrings of stateful accounts (protocol Alpha
 * onwards). octez.js decodes, encodes, hashes and orders them, but neither signs nor verifies
 * with them: the node checks their signatures.
 */
export class SLHDSAPublicKey implements PublicKey {
  #key: Uint8Array;
  readonly parameterSet: SLHDSAParameterSet;

  /** @param src the key in Base58Check, or its tag followed by the FIPS 205 key */
  constructor(src: string | Uint8Array) {
    const key =
      typeof src === 'string' ? b58DecodeAndCheckPrefix(src, [...slhdsaPublicKeyPrefixes])[0] : src;
    const parameterSet = slhdsaParameterSetOfPublicKey(key);
    if (parameterSet === undefined) {
      throw new InvalidPublicKeyError('Invalid SLH-DSA public key');
    }
    this.#key = Uint8Array.from(key);
    this.parameterSet = parameterSet;
  }

  compare(other: PublicKey): number {
    if (!(other instanceof SLHDSAPublicKey)) {
      throw new InvalidPublicKeyError('SLH-DSA key expected');
    }
    return compareArrays(this.#key, other.#key);
  }

  hash(): string {
    return b58Encode(blake2b(this.#key, { dkLen: 20 }), PrefixV2.SLHDSAPublicKeyHash);
  }

  bytes(): Uint8Array {
    return this.#key.slice();
  }

  toProtocol(): Uint8Array {
    return mergebuf(new Uint8Array([5]), this.#key);
  }

  toString(): string {
    return b58Encode(this.#key, slhdsaPublicKeyPrefix(this.parameterSet));
  }
}
