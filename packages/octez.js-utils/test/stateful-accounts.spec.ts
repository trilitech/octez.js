import bs58check from 'bs58check';
import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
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

// The payload of a packed Michelson bytes value: 0x05, 0x0a, a 4-byte length, the bytes.
const packedBytes = (packed: string) => packed.slice(12);

describe('tza accounts, BLS48-581 and SLH-DSA keys: Octez reference vectors', () => {
  it.each([
    ['tza', [6, 161, 241], 20],
    ['tz7', [6, 161, 174], 20],
    ['B8pk', [3, 162, 16, 82], 73],
    ['B8sk', [2, 174, 177, 115], 65],
    ['B8esk', [1, 130, 128, 114, 36], 89],
    ['B8sig', [1, 129, 89, 184, 154], 584],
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

  describe('BLS48-581 keys and signatures (tz7, protocol Vienna)', () => {
    const v = vienna.bls48;

    it('encodes the public key with the tag 7', () => {
      expect(validatePublicKey(v.publicKey)).toBe(ValidationResult.VALID);
      const binary = packedBytes(v.packedKey);
      expect(binary).toBe('07' + v.publicKeyBytes);
      expect(b58DecodePublicKey(v.publicKey)).toBe(binary);
      expect(encodeKey(binary)).toBe(v.publicKey);
    });

    it('derives and encodes the public key hash (tz7) with the tag 7', () => {
      expect(getPkhfromPk(v.publicKey)).toBe(v.publicKeyHash);
      expect(validateKeyHash(v.publicKeyHash)).toBe(ValidationResult.VALID);
      const binary = packedBytes(v.packedKeyHash);
      expect(binary.slice(0, 2)).toBe('07');
      expect(b58DecodePublicKeyHash(v.publicKeyHash)).toBe(binary);
      expect(encodeKeyHash(binary)).toBe(v.publicKeyHash);
    });

    it('encodes signatures in one part', () => {
      expect(validateSignature(v.signature)).toBe(ValidationResult.VALID);
      expect(v.signature).not.toContain(MULTIPART_SEPARATOR);
      const [payload, prefix] = b58DecodeAndCheckPrefix(v.signature);
      expect(prefix).toBe(PrefixV2.BLS48_581Signature);
      expect(Buffer.from(payload).toString('hex')).toBe(v.signatureBytes);
      expect(packedBytes(v.packedSignature)).toBe(v.signatureBytes);
    });

    it('encodes the secret key', () => {
      const secretKey = b58Encode(v.secretKeyBytes, PrefixV2.BLS48_581SecretKey);
      expect(secretKey.startsWith('B8sk')).toBe(true);
      const [payload, prefix] = b58DecodeAndCheckPrefix(secretKey);
      expect(prefix).toBe(PrefixV2.BLS48_581SecretKey);
      expect(Buffer.from(payload).toString('hex')).toBe(v.secretKeyBytes);
    });

    it('leaves the verification of its signatures to the node', () => {
      expect(() => verifySignature(v.message, v.publicKey, v.signature)).toThrow(/BLS48-581/);
    });
  });

  describe('SLH-DSA keys and signatures (protocol Vienna)', () => {
    const v = vienna.slhdsa;

    it.each([
      ['SLpk', [8, 203, 35, 64], 32],
      ['SLsk', [130, 168, 237], 64],
      ['SLesk', [73, 142, 210, 3], 88],
      ['SLsig', [2, 239, 24, 75, 137], 7856],
    ])('registers the Octez %s encoding', (prefix, bytes, length) => {
      expect(prefixV2).toHaveProperty(prefix, Uint8Array.from(bytes));
      expect(payloadLength).toHaveProperty(prefix, length);
    });

    it('has one parameter set, SLH-DSA-SHA2-128s', () => {
      expect(SLHDSA_PARAMETER_SETS.map((p) => p.name)).toEqual(['sha2-128s']);
    });

    it('decodes, encodes and hashes a key as the node', () => {
      const [payload, prefix] = b58DecodeAndCheckPrefix(v.publicKey);
      expect(prefix).toBe(PrefixV2.SLHDSAPublicKey);
      expect(Buffer.from(payload).toString('hex')).toBe(v.publicKeyBytes);
      expect(b58Encode(v.publicKeyBytes, PrefixV2.SLHDSAPublicKey)).toBe(v.publicKey);
      expect(validatePublicKey(v.publicKey)).toBe(ValidationResult.VALID);
      // The binary key: the tag 5, then the FIPS 205 key (no parameter-set byte).
      expect(b58DecodePublicKey(v.publicKey)).toBe(packedBytes(v.packedKey));
      expect(encodeKey(packedBytes(v.packedKey))).toBe(v.publicKey);
      expect(getPkhfromPk(v.publicKey)).toBe(v.publicKeyHash);
      expect(b58DecodePublicKeyHash(v.publicKeyHash)).toBe(packedBytes(v.packedKeyHash));
      expect(encodeKeyHash(packedBytes(v.packedKeyHash))).toBe(v.publicKeyHash);
      expect(b58Encode(v.secretKeyBytes, PrefixV2.SLHDSASecretKey).startsWith('SLsk')).toBe(true);
    });

    it('decodes the multipart signature of the node, and encodes it back', () => {
      expect(validateSignature(v.signature)).toBe(ValidationResult.VALID);
      const [payload, prefix] = b58DecodeAndCheckPrefix(v.signature);
      expect(prefix).toBe(PrefixV2.SLHDSASignature);
      expect(Buffer.from(payload).toString('hex')).toBe(v.signatureBytes);
      expect(b58Encode(v.signatureBytes, PrefixV2.SLHDSASignature)).toBe(v.signature);
      // 5 bytes of prefix, 7856 of signature and 4 of checksum of the whole value: 7 parts of
      // 1024 bytes, then 697.
      const parts = v.signature.split(MULTIPART_SEPARATOR);
      expect(parts.map((part) => bs58check.decode(part).length)).toEqual([
        1024, 1024, 1024, 1024, 1024, 1024, 1024, 697,
      ]);
      expect(parts[0].startsWith('SLsig')).toBe(true);
    });

    it('rejects a signature with a missing, a moved, an extra or a changed part', () => {
      const parts = v.signature.split(MULTIPART_SEPARATOR);
      const join = (ps: string[]) => ps.join(MULTIPART_SEPARATOR);
      expect(validateSignature(join(parts.slice(0, -1)))).not.toBe(ValidationResult.VALID);
      expect(validateSignature(join([parts[0], parts[2], parts[1], ...parts.slice(3)]))).not.toBe(
        ValidationResult.VALID
      );
      expect(validateSignature(join([...parts, parts[1]]))).not.toBe(ValidationResult.VALID);
      // A part whose own checksum holds but which changes the value: the checksum of the whole
      // value catches it.
      const changed = Buffer.from(bs58check.decode(parts[3]));
      changed[10] ^= 1;
      expect(
        validateSignature(
          join([...parts.slice(0, 3), bs58check.encode(changed), ...parts.slice(4)])
        )
      ).toBe(ValidationResult.INVALID_CHECKSUM);
    });

    it('verifies a signature as the node (pure FIPS 205 over the Blake2b digest)', () => {
      expect(verifySignature(v.message, v.publicKey, v.signature)).toBe(true);
      expect(verifySignature(v.message + '00', v.publicKey, v.signature)).toBe(false);
      expect(verifySignature(v.message, vienna.upgrade.rescuePublicKey, v.signature)).toBe(false);
    });
  });
});
