import bs58check from 'bs58check';
import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { prefixV2 } from '../src/constants';
import {
  ACCOUNT_HASH_TZX_TAG,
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
  ValidationResult,
  verifySignature,
} from '../src/octez.js-utils';
import { UnsupportedActionError } from '@tezos-x/octez.js-core';

// The payload of a packed Michelson bytes value: 0x05, 0x0a, a 4-byte length, the bytes.
const packedBytes = (packed: string) => packed.slice(12);

describe('tzx accounts and FAEST-128f keys: Octez reference vectors', () => {
  it.each([
    ['tzx', [6, 162, 39], 20],
    ['tz7', [6, 161, 174], 20],
    ['fapk', [13, 99, 98, 66], 32],
    ['fask', [13, 99, 118, 138], 32],
    ['faesk', [7, 137, 170, 193, 228], 56],
    ['fasig', [4, 119, 137, 132, 228], 5170],
  ])('registers the Octez %s encoding', (prefix, bytes, length) => {
    expect(prefixV2).toHaveProperty(prefix, Uint8Array.from(bytes));
    expect(payloadLength).toHaveProperty(prefix, length);
  });

  describe('tzx account hashes', () => {
    const tzx = fixture.tzxAccount.address;
    // Michelson PACK of an address: 0x05 0x0a, the length, then the binary contract.
    const binaryContract = packedBytes(fixture.packed.tzxAddress);

    it('is an address and an account hash, but not a key hash', () => {
      expect(validateAddress(tzx)).toBe(ValidationResult.VALID);
      expect(validateAccountHash(tzx)).toBe(ValidationResult.VALID);
      expect(validateKeyHash(tzx)).toBe(ValidationResult.PREFIX_NOT_ALLOWED);
      expect(validateAccountHash('KT1UpgradeToStatefuLAccountNow2YZN5k')).toBe(
        ValidationResult.PREFIX_NOT_ALLOWED
      );
    });

    it('encodes a tzx contract as Octez: 0x00, the tag 0xff and the hash', () => {
      expect(binaryContract.slice(0, 4)).toBe('00ff');
      expect(b58DecodeAddress(tzx)).toBe(binaryContract);
      expect(encodeAddress(binaryContract)).toBe(tzx);
    });

    it('encodes a tzx account hash with the tag 0xff', () => {
      expect(ACCOUNT_HASH_TZX_TAG).toBe(0xff);
      expect(b58DecodeAccountHash(tzx)).toBe(binaryContract.slice(2));
      expect(encodeAccountHash(binaryContract.slice(2))).toBe(tzx);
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
});
