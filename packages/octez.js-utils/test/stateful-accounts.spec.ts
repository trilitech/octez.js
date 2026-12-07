import bs58check from 'bs58check';
import { createHash } from 'node:crypto';
import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { prefixV2 } from '../src/constants';
import {
  ACCOUNT_HASH_TZA_TAG,
  b58DecodeAccountHash,
  b58DecodeAddress,
  b58DecodeAndCheckPrefix,
  b58DecodePublicKey,
  b58DecodePublicKeyHash,
  b58Encode,
  encodeAccountHash,
  encodeAddress,
  encodeKey,
  encodeKeyHash,
  getPkhfromPk,
  MULTIPART_SEPARATOR,
  payloadLength,
  PrefixV2,
  validateAccountHash,
  validateAddress,
  validateKeyHash,
  validatePublicKey,
  validateSignature,
  SLHDSA_PARAMETER_SETS,
  ValidationResult,
  verifySignature,
} from '../src/octez.js-utils';
import { UnsupportedActionError } from '@tezos-x/octez.js-core';

// The payload of a packed Michelson bytes value: 0x05, 0x0a, a 4-byte length, the bytes.
const packedBytes = (packed: string) => packed.slice(12);

describe('tza accounts, FAEST-128f and SLH-DSA keys: Octez reference vectors', () => {
  it.each([
    ['tza', [6, 161, 241], 20],
    ['tz7', [6, 161, 174], 20],
    ['fapk', [13, 99, 98, 66], 32],
    ['fask', [13, 99, 118, 138], 32],
    ['faesk', [7, 137, 170, 193, 228], 56],
    ['fasig', [4, 119, 137, 132, 228], 5170],
  ])('registers the Octez %s encoding', (prefix, bytes, length) => {
    expect(prefixV2).toHaveProperty(prefix, Uint8Array.from(bytes));
    expect(payloadLength).toHaveProperty(prefix, length);
  });

  describe('tza account hashes', () => {
    const tza = fixture.tzaAccount.address;
    // Michelson PACK of an address: 0x05 0x0a, the length, then the binary contract.
    const binaryContract = packedBytes(fixture.packed.tzaAddress);

    it('is an address and an account hash, but not a key hash', () => {
      expect(validateAddress(tza)).toBe(ValidationResult.VALID);
      expect(validateAccountHash(tza)).toBe(ValidationResult.VALID);
      expect(validateKeyHash(tza)).toBe(ValidationResult.PREFIX_NOT_ALLOWED);
      expect(validateAccountHash('KT1UpgradeToStatefuLAccountNow2YZN5k')).toBe(
        ValidationResult.PREFIX_NOT_ALLOWED
      );
    });

    it('encodes a tza contract as Octez: 0x00, the tag 0xff and the hash', () => {
      expect(binaryContract.slice(0, 4)).toBe('00ff');
      expect(b58DecodeAddress(tza)).toBe(binaryContract);
      expect(encodeAddress(binaryContract)).toBe(tza);
    });

    it('encodes a tza account hash with the tag 0xff', () => {
      expect(ACCOUNT_HASH_TZA_TAG).toBe(0xff);
      expect(b58DecodeAccountHash(tza)).toBe(binaryContract.slice(2));
      expect(encodeAccountHash(binaryContract.slice(2))).toBe(tza);
    });

    it('keeps the encoding of public key hashes as account hashes', () => {
      const pkh = fixture.keys.bootstrap1.publicKeyHash;
      expect(b58DecodeAccountHash(pkh)).toBe(b58DecodePublicKeyHash(pkh));
      expect(encodeAccountHash(b58DecodePublicKeyHash(pkh))).toBe(pkh);
    });
  });

  describe('FAEST-128f keys and signatures', () => {
    const { publicKey, publicKeyHash, secretKey } = fixture.keys.faest;

    it('encodes the public key with the tag 6', () => {
      expect(validatePublicKey(publicKey)).toBe(ValidationResult.VALID);
      const binary = packedBytes(fixture.packed.faestKey);
      expect(binary.slice(0, 2)).toBe('06');
      expect(b58DecodePublicKey(publicKey)).toBe(binary);
      expect(encodeKey(binary)).toBe(publicKey);
    });

    it('derives and encodes the public key hash (tz7) with the tag 6', () => {
      expect(getPkhfromPk(publicKey)).toBe(publicKeyHash);
      expect(validateKeyHash(publicKeyHash)).toBe(ValidationResult.VALID);
      const binary = packedBytes(fixture.packed.faestKeyHash);
      expect(b58DecodePublicKeyHash(publicKeyHash)).toBe(binary);
      expect(encodeKeyHash(binary)).toBe(publicKeyHash);
    });

    it('decodes the secret key', () => {
      const [payload, prefix] = b58DecodeAndCheckPrefix(secretKey);
      expect(prefix).toBe(PrefixV2.FAESTSecretKey);
      expect(payload).toHaveLength(32);
      expect(b58Encode(payload, PrefixV2.FAESTSecretKey)).toBe(secretKey);
    });

    describe('multipart signatures', () => {
      const signature = fixture.signatures.faest;
      const raw = packedBytes(fixture.packed.faestSignature);

      it('decodes the signature of Octez to its raw bytes', () => {
        expect(validateSignature(signature)).toBe(ValidationResult.VALID);
        const [payload, prefix] = b58DecodeAndCheckPrefix(signature);
        expect(prefix).toBe(PrefixV2.FAESTSignature);
        expect(Buffer.from(payload).toString('hex')).toBe(raw);
      });

      it('encodes the raw bytes as Octez, in parts of 1024 bytes', () => {
        expect(b58Encode(raw, PrefixV2.FAESTSignature)).toBe(signature);
        const parts = signature.split(MULTIPART_SEPARATOR);
        // 5 bytes of prefix and 5170 of signature: 5 parts of 1024 bytes, then 55 bytes.
        expect(parts.map((part) => bs58check.decode(part).length)).toEqual([
          1024, 1024, 1024, 1024, 1024, 55,
        ]);
        expect(parts[0].startsWith('fasig')).toBe(true);
      });

      it('rejects a signature with a missing, a changed or an extra part', () => {
        const parts = signature.split(MULTIPART_SEPARATOR);
        expect(validateSignature(parts.slice(0, -1).join(MULTIPART_SEPARATOR))).not.toBe(
          ValidationResult.VALID
        );
        const swapped = [parts[1], parts[0], ...parts.slice(2)].join(MULTIPART_SEPARATOR);
        expect(validateSignature(swapped)).not.toBe(ValidationResult.VALID);
        expect(validateSignature(`${signature}${MULTIPART_SEPARATOR}${parts[5]}`)).not.toBe(
          ValidationResult.VALID
        );
        const corrupted = [...parts.slice(0, 5), parts[5].slice(0, -1) + 'x'].join(
          MULTIPART_SEPARATOR
        );
        expect(validateSignature(corrupted)).toBe(ValidationResult.INVALID_CHECKSUM);
      });

      it('does not decode the signature as a single part', () => {
        const single = bs58check.encode(
          Buffer.concat([Buffer.from(prefixV2[PrefixV2.FAESTSignature]), Buffer.from(raw, 'hex')])
        );
        expect(validateSignature(single)).not.toBe(ValidationResult.VALID);
      });
    });

    it('refuses to verify a FAEST signature, which only the node can check', () => {
      expect(() => verifySignature(fixture.message, publicKey, fixture.signatures.faest)).toThrow(
        UnsupportedActionError
      );
    });
  });

  describe('SLH-DSA keys and signatures', () => {
    // Synthetic signature bytes, as in the generator: Octez only checks their length.
    const synthetic = (length: number) =>
      Buffer.from(Array.from({ length }, (_, i) => (i * 7 + length) & 0xff)).toString('hex');
    const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

    it.each([
      ['tz6', [6, 161, 171], 20],
      ['SLpk1', [115, 141, 91, 52], 33],
      ['SLpk3', [212, 2, 85, 91], 49],
      ['SLpk5', [1, 132, 251, 185, 35], 65],
      ['SLsk1', [1, 132, 255, 57, 225], 65],
      ['SLsk3', [22, 147, 198, 186], 97],
      ['SLsk5', [76, 0, 118, 33], 129],
      ['SLesk1', [218, 254, 155, 108, 93], 89],
      ['SLesk3', [12, 181, 218, 189, 204], 121],
      ['SLesk5', [42, 201, 115, 84, 156], 153],
      ['SLsig1s', [2, 239, 24, 75, 137, 109], 7856],
      ['SLsig1f', [2, 239, 24, 75, 137, 69], 17088],
      ['SLsig3s', [2, 239, 24, 75, 138, 241], 16224],
      ['SLsig3f', [2, 239, 24, 75, 138, 201], 35664],
      ['SLsig5s', [2, 239, 24, 75, 140, 117], 29792],
      ['SLsig5f', [2, 239, 24, 75, 140, 77], 49856],
    ])('registers the Octez %s encoding', (prefix, bytes, length) => {
      expect(prefixV2).toHaveProperty(prefix, Uint8Array.from(bytes));
      expect(payloadLength).toHaveProperty(prefix, length);
    });

    it.each(Object.entries(fixture.slhdsaKeys))(
      'encodes, decodes and hashes the %s key as Octez',
      (set, { publicKey, publicKeyHash }) => {
        const parameterSet = SLHDSA_PARAMETER_SETS.find(({ name }) => name === set);
        expect(validatePublicKey(publicKey)).toBe(ValidationResult.VALID);
        // Michelson PACK of a key: 0x05 0x0a, the length, then the tag 5 and the tagged key.
        const binary = packedBytes(
          fixture.packed.slhdsaKeys[set as keyof typeof fixture.slhdsaKeys]
        );
        expect(binary.slice(0, 4)).toBe(`05${parameterSet!.tag.toString(16).padStart(2, '0')}`);
        expect(binary.length / 2).toBe(2 + parameterSet!.publicKeySize);
        expect(b58DecodePublicKey(publicKey)).toBe(binary);
        expect(encodeKey(binary)).toBe(publicKey);
        expect(getPkhfromPk(publicKey)).toBe(publicKeyHash);
        expect(publicKeyHash.startsWith('tz6')).toBe(true);
      }
    );

    it('encodes the public key hash (tz6) with the tag 5', () => {
      const { publicKeyHash } = fixture.slhdsaKeys['sha2-128s'];
      expect(validateKeyHash(publicKeyHash)).toBe(ValidationResult.VALID);
      const binary = packedBytes(fixture.packed.slhdsaKeyHash);
      expect(binary.slice(0, 2)).toBe('05');
      expect(b58DecodePublicKeyHash(publicKeyHash)).toBe(binary);
      expect(encodeKeyHash(binary)).toBe(publicKeyHash);
    });

    it('rejects a key whose parameter set is of another security category than its prefix', () => {
      const { publicKey } = fixture.slhdsaKeys['sha2-128s'];
      const [payload] = b58DecodeAndCheckPrefix(publicKey);
      // A category-1 key (tag 0) with the tag of a category-3 parameter set (tag 4).
      const wrong = b58Encode(Uint8Array.from([4, ...payload.slice(1)]), PrefixV2.SLHDSA1PublicKey);
      expect(validatePublicKey(wrong)).not.toBe(ValidationResult.VALID);
      expect(() => b58DecodePublicKey(wrong)).toThrow();
    });

    it('decodes the multipart signature of Octez to its raw bytes, and encodes it back', () => {
      const signature = fixture.signatures.slhdsa;
      const raw = packedBytes(fixture.packed.slhdsaSignature);
      expect(validateSignature(signature)).toBe(ValidationResult.VALID);
      const [payload, prefix] = b58DecodeAndCheckPrefix(signature);
      expect(prefix).toBe(PrefixV2.SLHDSA1sSignature);
      expect(Buffer.from(payload).toString('hex')).toBe(raw);
      expect(b58Encode(raw, PrefixV2.SLHDSA1sSignature)).toBe(signature);
      expect(signature.split(MULTIPART_SEPARATOR)[0].startsWith('SLsig1s')).toBe(true);
    });

    it.each(fixture.slhdsaSignatureVectors.map((v) => [v.length, v] as const))(
      'encodes a signature of %i bytes as Octez',
      (length, { base58Sha256, base58Head }) => {
        const prefix = [
          PrefixV2.SLHDSA1sSignature,
          PrefixV2.SLHDSA3sSignature,
          PrefixV2.SLHDSA1fSignature,
          PrefixV2.SLHDSA5sSignature,
          PrefixV2.SLHDSA3fSignature,
          PrefixV2.SLHDSA5fSignature,
        ][[7856, 16224, 17088, 29792, 35664, 49856].indexOf(length)];
        const encoded = b58Encode(synthetic(length), prefix);
        expect(encoded.slice(0, 16)).toBe(base58Head);
        expect(sha256(encoded)).toBe(base58Sha256);
        expect(validateSignature(encoded)).toBe(ValidationResult.VALID);
        expect(Buffer.from(b58DecodeAndCheckPrefix(encoded)[0]).toString('hex')).toBe(
          synthetic(length)
        );
      },
      // Base58 of a long signature takes a while when the whole test suite runs in parallel.
      30_000
    );

    it('checks the length of a signature against the parameter set of the key', () => {
      const { publicKey } = fixture.slhdsaKeys['sha2-128s'];
      const other = b58Encode(synthetic(17088), PrefixV2.SLHDSA1fSignature);
      expect(verifySignature(fixture.message, publicKey, other)).toBe(false);
      expect(() => verifySignature(fixture.message, publicKey, fixture.signatures.slhdsa)).toThrow(
        UnsupportedActionError
      );
    });
  });
});
