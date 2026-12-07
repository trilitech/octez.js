import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { FAESTPublicKey, InMemorySigner, publicKeyFromString } from '../src/octez.js-signer';
import { b58DecodePublicKey } from '@tezos-x/octez.js-utils';

describe('FAEST-128f public keys', () => {
  const { publicKey, publicKeyHash, secretKey } = fixture.keys.faest;

  it('decodes, hashes and encodes a key as Octez', () => {
    const key = publicKeyFromString(publicKey);
    expect(key).toBeInstanceOf(FAESTPublicKey);
    expect(key.hash()).toBe(publicKeyHash);
    expect(key.toString()).toBe(publicKey);
    expect(Buffer.from(key.toProtocol()).toString('hex')).toBe(b58DecodePublicKey(publicKey));
  });

  it('compares FAEST keys only with FAEST keys', () => {
    const key = new FAESTPublicKey(publicKey);
    expect(key.compare(new FAESTPublicKey(publicKey))).toBe(0);
    expect(() => key.compare(publicKeyFromString(fixture.keys.second.publicKey))).toThrow();
  });

  it('does not sign: the in-memory signer refuses FAEST secret keys', () => {
    expect(() => new InMemorySigner(secretKey)).toThrow();
  });
});
