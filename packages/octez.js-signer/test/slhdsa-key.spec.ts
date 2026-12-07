import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { InMemorySigner, publicKeyFromString, SLHDSAPublicKey } from '../src/octez.js-signer';
import { b58DecodePublicKey, b58Encode, PrefixV2 } from '@tezos-x/octez.js-utils';

describe('SLH-DSA public keys', () => {
  it.each(Object.entries(fixture.slhdsaKeys))(
    'decodes, hashes and encodes an SLH-DSA-%s key as Octez',
    (set, { publicKey, publicKeyHash }) => {
      const key = publicKeyFromString(publicKey);
      expect(key).toBeInstanceOf(SLHDSAPublicKey);
      expect((key as SLHDSAPublicKey).parameterSet.name).toBe(set);
      expect(key.hash()).toBe(publicKeyHash);
      expect(key.toString()).toBe(publicKey);
      expect(Buffer.from(key.toProtocol()).toString('hex')).toBe(b58DecodePublicKey(publicKey));
    }
  );

  it('orders SLH-DSA keys by their bytes (tag first), and only with SLH-DSA keys', () => {
    const [a, b] = [fixture.slhdsaKeys['sha2-128s'], fixture.slhdsaKeys['sha2-256f']].map(
      ({ publicKey }) => new SLHDSAPublicKey(publicKey)
    );
    expect(a.compare(b)).toBe(-1);
    expect(b.compare(a)).toBe(1);
    expect(a.compare(new SLHDSAPublicKey(a.toString()))).toBe(0);
    expect(() => a.compare(publicKeyFromString(fixture.keys.second.publicKey))).toThrow();
  });

  it('refuses a key whose length is not that of its parameter set', () => {
    const bytes = new SLHDSAPublicKey(fixture.slhdsaKeys['sha2-128s'].publicKey).bytes();
    expect(() => new SLHDSAPublicKey(bytes.slice(0, -1))).toThrow();
    // The tag of SLH-DSA-SHA2-192s with a 32-byte key.
    expect(() => new SLHDSAPublicKey(Uint8Array.from([4, ...bytes.slice(1)]))).toThrow();
  });

  it('does not sign: the in-memory signer refuses SLH-DSA secret keys', () => {
    // The tag of SLH-DSA-SHA2-128s, then a 64-byte secret key.
    const secretKey = b58Encode(new Uint8Array(65), PrefixV2.SLHDSA1SecretKey);
    expect(secretKey.startsWith('SLsk1')).toBe(true);
    expect(() => new InMemorySigner(secretKey)).toThrow();
  });
});
