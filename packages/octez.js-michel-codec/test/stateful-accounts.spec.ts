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
