import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { Schema } from '../src/octez.js-michelson-encoder';

describe.each([
  { prim: 'address', value: fixture.tzaAccount.address, packed: fixture.packed.tzaAddress },
  {
    prim: 'key_hash',
    value: fixture.keys.faest.publicKeyHash,
    packed: fixture.packed.faestKeyHash,
  },
  { prim: 'key', value: fixture.keys.faest.publicKey, packed: fixture.packed.faestKey },
  { prim: 'signature', value: fixture.signatures.faest, packed: fixture.packed.faestSignature },
  {
    prim: 'key_hash',
    value: fixture.slhdsaKeys['sha2-128s'].publicKeyHash,
    packed: fixture.packed.slhdsaKeyHash,
  },
  ...Object.entries(fixture.slhdsaKeys).map(([set, key]) => ({
    prim: 'key',
    value: key.publicKey,
    packed: fixture.packed.slhdsaKeys[set as keyof typeof fixture.packed.slhdsaKeys],
  })),
  { prim: 'signature', value: fixture.signatures.slhdsa, packed: fixture.packed.slhdsaSignature },
])('$prim $value of stateful accounts, FAEST and SLH-DSA keys', ({ prim, value, packed }) => {
  const schema = new Schema({ prim });

  it('encodes a contract parameter', () => {
    expect(schema.Encode(value)).toEqual({ string: value });
  });

  it('decodes optimized RPC data using the Octez representation', () => {
    expect(schema.Execute({ bytes: packed.slice(12) })).toBe(value);
  });
});

it('orders tza addresses after public key hashes and before contracts, as Octez', () => {
  const schema = new Schema({ prim: 'set', args: [{ prim: 'address' }] });
  const tza = fixture.tzaAccount.address;
  const tz1 = fixture.keys.bootstrap1.publicKeyHash;
  const kt1 = fixture.upgrader;
  expect(schema.Encode([kt1, tza, tz1])).toEqual([
    { string: tz1 },
    { string: tza },
    { string: kt1 },
  ]);
});

it('orders FAEST keys after ML-DSA keys in a set (by their tag, as Octez)', () => {
  const schema = new Schema({ prim: 'set', args: [{ prim: 'key' }] });
  const faest = fixture.keys.faest.publicKey;
  const mldsa = fixture.keys.mldsa.publicKey;
  expect(schema.Encode([faest, mldsa])).toEqual([{ string: mldsa }, { string: faest }]);
});

it('orders SLH-DSA keys between ML-DSA and FAEST keys in a set (by their tag, as Octez)', () => {
  const schema = new Schema({ prim: 'set', args: [{ prim: 'key' }] });
  const faest = fixture.keys.faest.publicKey;
  const mldsa = fixture.keys.mldsa.publicKey;
  const slhdsa = fixture.slhdsaKeys['sha2-128s'].publicKey;
  expect(schema.Encode([faest, slhdsa, mldsa])).toEqual([
    { string: mldsa },
    { string: slhdsa },
    { string: faest },
  ]);
});

it('reads the keyring of a stateful account, a list of named keys', () => {
  const schema = new Schema({
    prim: 'list',
    args: [{ prim: 'pair', args: [{ prim: 'string' }, { prim: 'key' }] }],
  });
  const [init] = fixture.operations.initAccount.contents as {
    initial_storage: { prim: 'Pair'; args: [{ string: string }, { bytes: string }] }[];
  }[];
  expect(schema.Execute(init.initial_storage)).toEqual([
    { 0: 'default', 1: fixture.keys.second.publicKey },
  ]);
});
