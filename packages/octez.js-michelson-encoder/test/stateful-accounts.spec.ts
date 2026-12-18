import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import { Schema } from '../src/octez.js-michelson-encoder';

describe.each([
  { prim: 'address', value: fixture.tzaAccount.address, packed: fixture.packed.tzaAddress },
  // BLS48-581 (tz7, protocol Vienna), in the optimized forms of a Viennanet node.
  { prim: 'key_hash', value: vienna.bls48.publicKeyHash, packed: vienna.bls48.packedKeyHash },
  { prim: 'key', value: vienna.bls48.publicKey, packed: vienna.bls48.packedKey },
  { prim: 'signature', value: vienna.bls48.signature, packed: vienna.bls48.packedSignature },
  // SLH-DSA (protocol Vienna), packed by a Viennanet node.
  { prim: 'key_hash', value: vienna.slhdsa.publicKeyHash, packed: vienna.slhdsa.packedKeyHash },
  { prim: 'key', value: vienna.slhdsa.publicKey, packed: vienna.slhdsa.packedKey },
  { prim: 'signature', value: vienna.slhdsa.signature, packed: vienna.slhdsa.packedSignature },
])('$prim $value of stateful accounts, BLS48-581 and SLH-DSA keys', ({ prim, value, packed }) => {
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

it('orders BLS48-581 keys after ML-DSA keys in a set (by their tag, as Octez)', () => {
  const schema = new Schema({ prim: 'set', args: [{ prim: 'key' }] });
  const bls48 = vienna.bls48.publicKey;
  const mldsa = fixture.keys.mldsa.publicKey;
  expect(schema.Encode([bls48, mldsa])).toEqual([{ string: mldsa }, { string: bls48 }]);
});

it('orders SLH-DSA keys between ML-DSA and BLS48-581 keys in a set (by their tag, as Octez)', () => {
  const schema = new Schema({ prim: 'set', args: [{ prim: 'key' }] });
  const bls48 = vienna.bls48.publicKey;
  const mldsa = fixture.keys.mldsa.publicKey;
  const slhdsa = vienna.slhdsa.publicKey;
  expect(schema.Encode([bls48, slhdsa, mldsa])).toEqual([
    { string: mldsa },
    { string: slhdsa },
    { string: bls48 },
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
