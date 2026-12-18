import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  bls48PopProve,
  bls48PublicKey,
  bls48PublicKeyIsWellFormed,
  bls48Sign,
  compareArrays,
  InvalidPublicKeyError,
  mergebuf,
  payloadLength,
  PrefixV2,
} from '@tezos-x/octez.js-utils';
import { blake2b } from '@noble/hashes/blake2.js';
import { RawSignResult } from '@tezos-x/octez.js-core';
import { PublicKey, SigningKeyWithProofOfPossession } from './key-interface';

/**
 * A BLS48-581 secret key (B8sk..., or B8esk... encrypted): protocol Vienna's tz7 keys, which are
 * consensus and companion keys (`tz7_consensus_key_enable`) and keys of keyrings; Vienna does not
 * credit tz7 accounts yet (`tz7_account_enable`). It signs as Octez does, with the
 * proof-of-possession scheme over the message itself (after the watermark), and proves
 * possession of the public key or of a given message (see `bls48-581` in octez.js-utils, which
 * is not constant time). A signature takes about a quarter of a second.
 */
export class BLS48Key implements SigningKeyWithProofOfPossession {
  #key: Uint8Array;
  #publicKey: Uint8Array;

  constructor(key: string, decrypt?: (k: Uint8Array) => Uint8Array) {
    const [data, prefix] = b58DecodeAndCheckPrefix(key, [
      PrefixV2.BLS48_581EncryptedSecretKey,
      PrefixV2.BLS48_581SecretKey,
    ]);
    let keyData = data;
    if (prefix === PrefixV2.BLS48_581EncryptedSecretKey) {
      if (decrypt === undefined) throw new Error('decryption function is not provided');
      keyData = decrypt(keyData);
    }
    this.#key = Uint8Array.from(keyData);
    this.#publicKey = bls48PublicKey(this.#key);
  }

  private result(signature: Uint8Array): RawSignResult {
    const encoded = b58Encode(signature, PrefixV2.BLS48_581Signature);
    return { rawSignature: signature, sig: encoded, prefixSig: encoded };
  }

  sign(message: Uint8Array): RawSignResult {
    return this.result(bls48Sign(this.#key, message));
  }

  /**
   * A proof of possession of the public key, or of another BLS48-581 public key given (as
   * `octez-client create bls proof` for tz4 keys).
   */
  provePossession(overridePublicKey?: string): RawSignResult {
    let message = this.#publicKey;
    if (overridePublicKey !== undefined) {
      try {
        if (typeof overridePublicKey !== 'string') throw new Error('Expected a public key');
        message = b58DecodeAndCheckPrefix(overridePublicKey, [PrefixV2.BLS48_581PublicKey], true);
        if (!bls48PublicKeyIsWellFormed(message)) throw new Error('Not a BLS48-581 key');
      } catch {
        throw new InvalidPublicKeyError(
          'BLS48-581 override public key',
          'Expecting a valid BLS48-581 public key'
        );
      }
    }
    return this.result(bls48PopProve(this.#key, message));
  }

  /**
   * A proof-of-possession signature of a message: protocol Vienna's proofs which bind a key to an
   * account or a baker (keyring keys, consensus and companion keys) are such signatures.
   */
  provePossessionOf(message: Uint8Array): RawSignResult {
    return this.result(bls48PopProve(this.#key, message));
  }

  publicKey(): PublicKey {
    return new BLS48PublicKey(this.#publicKey);
  }

  secretKey(): string {
    return b58Encode(this.#key, PrefixV2.BLS48_581SecretKey);
  }
}

/** A BLS48-581 public key (B8pk...): a compressed G1 point, 73 bytes; its hash is tz7. */
export class BLS48PublicKey implements PublicKey {
  #key: Uint8Array;

  constructor(src: string | Uint8Array) {
    const key =
      typeof src === 'string'
        ? b58DecodeAndCheckPrefix(src, [PrefixV2.BLS48_581PublicKey])[0]
        : src;
    if (key.length !== payloadLength[PrefixV2.BLS48_581PublicKey]) {
      throw new InvalidPublicKeyError('Invalid BLS48-581 public key length');
    }
    this.#key = Uint8Array.from(key);
  }

  compare(other: PublicKey): number {
    if (!(other instanceof BLS48PublicKey)) {
      throw new InvalidPublicKeyError('BLS48-581 key expected');
    }
    return compareArrays(this.#key, other.#key);
  }

  hash(): string {
    return b58Encode(blake2b(this.#key, { dkLen: 20 }), PrefixV2.BLS48_581PublicKeyHash);
  }

  bytes(): Uint8Array {
    return this.#key.slice();
  }

  toProtocol(): Uint8Array {
    return mergebuf(new Uint8Array([7]), this.#key);
  }

  toString(): string {
    return b58Encode(this.#key, PrefixV2.BLS48_581PublicKey);
  }
}
