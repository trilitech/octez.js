import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import {
  assertDataValid,
  MichelsonType,
  packDataBytes,
  unpackDataBytes,
} from '../src/octez.js-michel-codec';

// Octez packs the values (`octez-client hash data`) of the new kinds of keys, key hashes,
// signatures and addresses of stateful accounts (SLH-DSA and BLS48-581: protocol Vienna, from a
// Viennanet node).
const cases: { name: string; type: MichelsonType; value: string; packed: string }[] = [
  {
    name: 'address of a tza account',
    type: { prim: 'address' },
    value: fixture.tzaAccount.address,
    packed: fixture.packed.tzaAddress,
  },
  // BLS48-581 (tz7, protocol Vienna): the optimized forms a Viennanet node gives.
  {
    name: 'BLS48-581 key hash',
    type: { prim: 'key_hash' },
    value: vienna.bls48.publicKeyHash,
    packed: vienna.bls48.packedKeyHash,
  },
  {
    name: 'BLS48-581 key',
    type: { prim: 'key' },
    value: vienna.bls48.publicKey,
    packed: vienna.bls48.packedKey,
  },
  {
    name: 'BLS48-581 signature',
    type: { prim: 'signature' },
    value: vienna.bls48.signature,
    packed: vienna.bls48.packedSignature,
  },
  // SLH-DSA (protocol Vienna, SLH-DSA-SHA2-128s): packed by a Viennanet node.
  {
    name: 'SLH-DSA key',
    type: { prim: 'key' },
    value: vienna.slhdsa.publicKey,
    packed: vienna.slhdsa.packedKey,
  },
  {
    name: 'SLH-DSA key hash',
    type: { prim: 'key_hash' },
    value: vienna.slhdsa.publicKeyHash,
    packed: vienna.slhdsa.packedKeyHash,
  },
  {
    name: 'SLH-DSA-SHA2-128s signature',
    type: { prim: 'signature' },
    value: vienna.slhdsa.signature,
    packed: vienna.slhdsa.packedSignature,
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
  // The packed key: 05, 0a, its 4-byte length, then the key tag (5) and the 32-byte key.
  const key = vienna.slhdsa.packedKey.slice(12);

  it('are the tag 5 and the 32 bytes of the FIPS 205 key, with no parameter-set byte', () => {
    expect(key).toBe(`05${vienna.slhdsa.publicKeyBytes}`);
  });

  it('reject a key of another length', () => {
    expect(() => assertDataValid({ bytes: `${key}00` }, { prim: 'key' })).toThrow();
  });
});

describe('tza account hashes', () => {
  it('are not key hashes', () => {
    expect(() =>
      assertDataValid({ string: fixture.tzaAccount.address }, { prim: 'key_hash' })
    ).toThrow();
    expect(() =>
      assertDataValid({ bytes: fixture.packed.tzaAddress.slice(14) }, { prim: 'key_hash' })
    ).toThrow();
  });

  it('are implicit contracts of type unit', () => {
    expect(() =>
      assertDataValid({ string: fixture.tzaAccount.address }, {
        prim: 'contract',
        args: [{ prim: 'unit' }],
      } as MichelsonType)
    ).not.toThrow();
  });

  it('keep an entrypoint after the hash', () => {
    const value = `${fixture.tzaAccount.address}%add_key`;
    const packed = packDataBytes({ string: value }, { prim: 'address' });
    expect(unpackDataBytes(packed, { prim: 'address' })).toEqual({ string: value });
  });
});

describe('the acknowledgment statement of an upgrade', () => {
  it('packs as the node packs it', () => {
    expect(packDataBytes({ string: vienna.upgrade.statement }, { prim: 'string' })).toEqual({
      bytes: vienna.upgrade.packedStatement,
    });
  });

  it('typechecks the parameter of the upgrade which Viennanet applied', () => {
    expect(() =>
      assertDataValid(vienna.upgrade.parameter.value as never, {
        prim: 'pair',
        args: [
          { prim: 'key' },
          { prim: 'pair', args: [{ prim: 'signature' }, { prim: 'signature' }] },
        ],
      })
    ).not.toThrow();
  });
});
