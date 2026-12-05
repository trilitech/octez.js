import { blake2b } from '@noble/hashes/blake2.js';
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  compareArrays,
  InvalidPublicKeyError,
  mergebuf,
  payloadLength,
  PrefixV2,
} from '@tezos-x/octez.js-utils';
import { PublicKey } from './key-interface';

/**
 * A FAEST-128f public key (fapk...). FAEST keys live in the keyrings of stateful accounts
 * (protocol Alpha onwards). octez.js decodes, encodes, hashes and orders them, but neither signs
 * nor verifies with them: the node checks their signatures.
 */
export class FAESTPublicKey implements PublicKey {
  #key: Uint8Array;

  constructor(src: string | Uint8Array) {
    const key =
      typeof src === 'string' ? b58DecodeAndCheckPrefix(src, [PrefixV2.FAESTPublicKey])[0] : src;
    if (key.length !== payloadLength[PrefixV2.FAESTPublicKey]) {
      throw new InvalidPublicKeyError('Invalid FAEST-128f public key length');
    }
    this.#key = Uint8Array.from(key);
  }

  compare(other: PublicKey): number {
    if (!(other instanceof FAESTPublicKey)) {
      throw new InvalidPublicKeyError('FAEST-128f key expected');
    }
    return compareArrays(this.#key, other.#key);
  }

  hash(): string {
    return b58Encode(blake2b(this.#key, { dkLen: 20 }), PrefixV2.FAESTPublicKeyHash);
  }

  bytes(): Uint8Array {
    return this.#key.slice();
  }

  toProtocol(): Uint8Array {
    return mergebuf(new Uint8Array([6]), this.#key);
  }

  toString(): string {
    return b58Encode(this.#key, PrefixV2.FAESTPublicKey);
  }
}
