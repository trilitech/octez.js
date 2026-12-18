import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import { InMemorySigner, publicKeyFromString, SLHDSAPublicKey } from '../src/octez.js-signer';
import { b58DecodePublicKey, b58Encode, PrefixV2, verifySignature } from '@tezos-x/octez.js-utils';
import { secretBox } from '@stablelib/nacl';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';

// SLH-DSA-SHA2-128s keys of protocol Vienna; the values come from a Viennanet node.
describe('SLH-DSA keys', () => {
  const v = vienna.slhdsa;

  it('decodes, hashes and encodes a key as the node', () => {
    const key = publicKeyFromString(v.publicKey);
    expect(key).toBeInstanceOf(SLHDSAPublicKey);
    expect((key as SLHDSAPublicKey).parameterSet.name).toBe('sha2-128s');
    expect(key.hash()).toBe(v.publicKeyHash);
    expect(key.toString()).toBe(v.publicKey);
    expect(Buffer.from(key.toProtocol()).toString('hex')).toBe(b58DecodePublicKey(v.publicKey));
    expect(Buffer.from(key.toProtocol()).toString('hex')).toBe(`05${v.publicKeyBytes}`);
  });

  it('orders SLH-DSA keys by their bytes, and only with SLH-DSA keys', () => {
    const a = new SLHDSAPublicKey(v.publicKey);
    const b = new SLHDSAPublicKey(vienna.upgrade.rescuePublicKey);
    expect(a.compare(b)).toBe(Buffer.compare(Buffer.from(a.bytes()), Buffer.from(b.bytes())));
    expect(a.compare(new SLHDSAPublicKey(a.toString()))).toBe(0);
    expect(() => a.compare(publicKeyFromString(fixture.keys.second.publicKey))).toThrow();
  });

  it('refuses a key of another length', () => {
    const bytes = new SLHDSAPublicKey(v.publicKey).bytes();
    expect(() => new SLHDSAPublicKey(bytes.slice(0, -1))).toThrow();
    expect(() => new SLHDSAPublicKey(Uint8Array.from([5, ...bytes]))).toThrow();
  });

  it('signs with an SLsk key: its key and address, and signatures the node checks alike', async () => {
    const secretKey = b58Encode(v.secretKeyBytes, PrefixV2.SLHDSASecretKey);
    expect(secretKey.startsWith('SLsk')).toBe(true);
    const signer = new InMemorySigner(secretKey);
    expect(await signer.publicKey()).toBe(v.publicKey);
    expect(await signer.publicKeyHash()).toBe(v.publicKeyHash);
    expect(await signer.secretKey()).toBe(secretKey);
    const { prefixSig, sbytes } = await signer.sign(v.message);
    // Hedged signing: not the node's bytes, but a signature of the same message by the same key.
    expect(prefixSig.startsWith('SLsig')).toBe(true);
    expect(verifySignature(v.message, v.publicKey, prefixSig)).toBe(true);
    // In an operation, the signature prefix marker and the tag 5 come before the signature.
    expect(sbytes.slice(v.message.length, v.message.length + 4)).toBe('ff05');
  }, 60_000);

  it('opens an encrypted SLesk key with its passphrase', async () => {
    // Encrypted as octez-client does: an 8-byte salt, then the secret key in a NaCl secretbox
    // under PBKDF2-HMAC-SHA512 (32768 rounds) of the passphrase, with a zero nonce.
    const salt = Uint8Array.from({ length: 8 }, (_, i) => i + 1);
    const box = secretBox(
      pbkdf2(sha512, 'vienna', salt, { c: 32768, dkLen: 32 }),
      new Uint8Array(24),
      Buffer.from(v.secretKeyBytes, 'hex')
    );
    const encrypted = b58Encode(
      Uint8Array.from([...salt, ...box]),
      PrefixV2.SLHDSAEncryptedSecretKey
    );
    expect(encrypted.startsWith('SLesk')).toBe(true);
    expect(await new InMemorySigner(encrypted, 'vienna').publicKey()).toBe(v.publicKey);
    expect(() => new InMemorySigner(encrypted, 'wrong')).toThrow();
  });
});
