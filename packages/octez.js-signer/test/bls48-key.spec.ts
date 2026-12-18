import { b58Encode, PrefixV2 } from '@tezos-x/octez.js-utils';
import { vienna } from '../../../test-fixtures/vienna';
import { InMemorySigner, publicKeyFromString } from '../src/octez.js-signer';
import { secretBox } from '@stablelib/nacl';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';

// A tz7 key of protocol Vienna (BLS48-581) and a signature by it, from Octez's reference vectors,
// in the forms a Viennanet node gives (test-fixtures/vienna.ts).
const v = vienna.bls48;
const secretKey = b58Encode(v.secretKeyBytes, PrefixV2.BLS48_581SecretKey);

describe('BLS48-581 keys (tz7, protocol Vienna)', () => {
  it('derives the public key and its tz7 hash as the node', async () => {
    const signer = new InMemorySigner(secretKey);
    expect(await signer.publicKey()).toBe(v.publicKey);
    expect(await signer.publicKeyHash()).toBe(v.publicKeyHash);
    expect(await signer.secretKey()).toBe(secretKey);
    expect(publicKeyFromString(v.publicKey).hash()).toBe(v.publicKeyHash);
  });

  it('signs as Octez: the proof-of-possession scheme over the message itself', async () => {
    const signer = new InMemorySigner(secretKey);
    const { prefixSig, sig } = await signer.sign(v.message);
    expect(prefixSig).toBe(v.signature);
    expect(sig).toBe(v.signature);
  });

  it('appends the signature to an operation behind the prefix tag 13', async () => {
    const signer = new InMemorySigner(secretKey);
    const { sbytes } = await signer.sign('03' + v.message, new Uint8Array([3]));
    // The whole signature follows the 0xff marker and the scheme tag.
    expect(sbytes.slice(2 + v.message.length, 2 + v.message.length + 4)).toBe('ff0d');
    expect(sbytes).toHaveLength(2 + v.message.length + 4 + 584 * 2);
  });

  it('proves possession of its key', async () => {
    const signer = new InMemorySigner(secretKey);
    expect(signer.canProvePossession).toBe(true);
    const { prefixSig } = await signer.provePossession();
    expect(prefixSig.startsWith('B8sig')).toBe(true);
    expect(prefixSig).not.toBe(v.signature);
  });

  it('opens an encrypted B8esk key with its passphrase', async () => {
    // Encrypted as octez-client does: an 8-byte salt, then the 65-byte key in a NaCl secretbox
    // under PBKDF2-HMAC-SHA512 (32768 rounds) of the passphrase, with a zero nonce.
    const salt = Uint8Array.from({ length: 8 }, (_, i) => i + 1);
    const box = secretBox(
      pbkdf2(sha512, 'vienna', salt, { c: 32768, dkLen: 32 }),
      new Uint8Array(24),
      Buffer.from(v.secretKeyBytes, 'hex')
    );
    const encrypted = b58Encode(
      Uint8Array.from([...salt, ...box]),
      PrefixV2.BLS48_581EncryptedSecretKey
    );
    expect(encrypted.startsWith('B8esk')).toBe(true);
    expect(await new InMemorySigner(encrypted, 'vienna').publicKey()).toBe(v.publicKey);
    expect(() => new InMemorySigner(encrypted, 'wrong')).toThrow();
  });
});
