import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import {
  assertDataValid,
  MichelsonType,
  packDataBytes,
  unpackDataBytes,
} from '../src/octez.js-michel-codec';

// Octez packs the values (`octez-client hash data`) of the new kinds of keys, key hashes,
// signatures and addresses of protocol Alpha.
const cases: { name: string; type: MichelsonType; value: string; packed: string }[] = [
  {
    name: 'address of a tzx account',
    type: { prim: 'address' },
    value: fixture.tzxAccount.address,
    packed: fixture.packed.tzxAddress,
  },
  {
    name: 'FAEST key hash',
    type: { prim: 'key_hash' },
    value: fixture.keys.faest.publicKeyHash,
    packed: fixture.packed.faestKeyHash,
  },
  {
    name: 'FAEST key',
    type: { prim: 'key' },
    value: fixture.keys.faest.publicKey,
    packed: fixture.packed.faestKey,
  },
  {
    name: 'FAEST signature',
    type: { prim: 'signature' },
    value: fixture.signatures.faest,
    packed: fixture.packed.faestSignature,
  },
  // SLH-DSA: a key carries the tag of its parameter set, and its hash (tz6) covers the tag.
  ...Object.entries(fixture.slhdsaKeys).map(([set, key]) => ({
    name: `SLH-DSA-${set} key`,
    type: { prim: 'key' } as MichelsonType,
    value: key.publicKey,
    packed: fixture.packed.slhdsaKeys[set as keyof typeof fixture.packed.slhdsaKeys],
  })),
  {
    name: 'SLH-DSA key hash',
    type: { prim: 'key_hash' },
    value: fixture.slhdsaKeys['sha2-128s'].publicKeyHash,
    packed: fixture.packed.slhdsaKeyHash,
  },
  {
    name: 'SLH-DSA-SHA2-128s signature',
    type: { prim: 'signature' },
    value: fixture.signatures.slhdsa,
    packed: fixture.packed.slhdsaSignature,
  },
];

describe.each(cases)('Michelson $name', ({ type, value, packed }) => {
  it('packs exactly as Octez does', () => {
    expect(packDataBytes({ string: value }, type)).toEqual({ bytes: packed });
  });

  it('unpacks the Octez representation', () => {
    expect(unpackDataBytes({ bytes: packed }, type)).toEqual({ string: value });
  });

  it('typechecks readable and optimized representations', () => {
    expect(() => assertDataValid({ string: value }, type)).not.toThrow();
    expect(() => assertDataValid({ bytes: packed.slice(12) }, type)).not.toThrow();
  });

  it('rejects a truncated optimized representation', () => {
    expect(() => assertDataValid({ bytes: packed.slice(12, -2) }, type)).toThrow();
  });
});

describe('SLH-DSA keys', () => {
  // The packed key: 05, 0a, its 4-byte length, then the key tag (5) and the parameter set tag.
  const key = fixture.packed.slhdsaKeys['sha2-128s'].slice(12);

  it('reject a parameter set tag which Octez does not know', () => {
    expect(() => assertDataValid({ bytes: `050c${key.slice(4)}` }, { prim: 'key' })).toThrow();
  });

  it('reject a key of the length of another security category', () => {
    // The tag of SLH-DSA-SHA2-192s (4) with the 32-byte key of SLH-DSA-SHA2-128s.
    expect(() => assertDataValid({ bytes: `0504${key.slice(4)}` }, { prim: 'key' })).toThrow();
  });
});

describe('tzx account hashes', () => {
  it('are not key hashes', () => {
    expect(() =>
      assertDataValid({ string: fixture.tzxAccount.address }, { prim: 'key_hash' })
    ).toThrow();
    expect(() =>
      assertDataValid({ bytes: fixture.packed.tzxAddress.slice(14) }, { prim: 'key_hash' })
    ).toThrow();
  });

  it('are implicit contracts of type unit', () => {
    expect(() =>
      assertDataValid({ string: fixture.tzxAccount.address }, {
        prim: 'contract',
        args: [{ prim: 'unit' }],
      } as MichelsonType)
    ).not.toThrow();
  });

  it('keep an entrypoint after the hash', () => {
    const value = `${fixture.tzxAccount.address}%add_key`;
    const packed = packDataBytes({ string: value }, { prim: 'address' });
    expect(unpackDataBytes(packed, { prim: 'address' })).toEqual({ string: value });
  });
});

describe('the consent statement of an upgrade', () => {
  it('packs as the bytes Octez shows', () => {
    expect(packDataBytes({ string: fixture.consent.statement }, { prim: 'string' })).toEqual({
      bytes: fixture.consent.packed,
    });
  });
});
