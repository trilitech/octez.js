import { blake2b } from '@noble/hashes/blake2.js';
import { slh_dsa_sha2_128s } from '@noble/post-quantum/slh-dsa.js';
import { InvalidKeyError, RawSignResult } from '@tezos-x/octez.js-core';
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  compareArrays,
  InvalidPublicKeyError,
  mergebuf,
  payloadLength,
  PrefixV2,
  slhdsaParameterSetOfPublicKey,
  slhdsaPublicKeyPrefix,
  slhdsaPublicKeyPrefixes,
  SLHDSAParameterSet,
} from '@tezos-x/octez.js-utils';
import { PublicKey, SigningKey } from './key-interface';

/**
 * An SLH-DSA-SHA2-128s secret key (SLsk..., or SLesk... encrypted): the 64-byte FIPS 205 secret
 * key, whose last 32 bytes are the public key. It signs as Octez from protocol Vienna: the pure
 * FIPS 205 signature, with an empty context, of the Blake2b-256 digest of the message (after its
 * watermark), hedged. A rescue key is one.
 */
export class SLHDSAKey implements SigningKey {
  #key: Uint8Array;

  constructor(key: string, decrypt?: (key: Uint8Array) => Uint8Array) {
    const [encoded, prefix] = b58DecodeAndCheckPrefix(key, [
      PrefixV2.SLHDSASecretKey,
      PrefixV2.SLHDSAEncryptedSecretKey,
    ]);
    let data = encoded;
    if (prefix === PrefixV2.SLHDSAEncryptedSecretKey) {
      if (!decrypt) throw new Error('decryption function is not provided');
      data = decrypt(data);
    }
    if (data.length !== payloadLength[PrefixV2.SLHDSASecretKey]) {
      throw new InvalidKeyError('Invalid SLH-DSA secret key length');
    }
    this.#key = Uint8Array.from(data);
  }

  sign(message: Uint8Array): RawSignResult {
    const rawSignature = slh_dsa_sha2_128s.sign(blake2b(message, { dkLen: 32 }), this.#key);
    const encoded = b58Encode(rawSignature, PrefixV2.SLHDSASignature);
    return { rawSignature, sig: encoded, prefixSig: encoded };
  }

  publicKey(): PublicKey {
    return new SLHDSAPublicKey(this.#key.subarray(32));
  }

  secretKey(): string {
    return b58Encode(this.#key, PrefixV2.SLHDSASecretKey);
  }
}

/**
 * An SLH-DSA-SHA2-128s public key (SLpk...): the FIPS 205 key (32 bytes). SLH-DSA keys live in the
 * keyrings of stateful accounts (protocol Vienna onwards); a rescue key is one.
 */
export class SLHDSAPublicKey implements PublicKey {
  #key: Uint8Array;
  readonly parameterSet: SLHDSAParameterSet;

  /** @param src the key in Base58Check, or the FIPS 205 key */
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
