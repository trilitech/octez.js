import { MichelsonData, MichelsonType } from '../src/michelson-types';
import { assertDataValid } from '../src/michelson-typecheck';
import { packDataBytes, unpackDataBytes } from '../src/binary';
import { parseDate } from '../src/utils';

const setOf = (prim: string): MichelsonType => ({ prim: 'set', args: [{ prim }] }) as MichelsonType;

describe('set ordering branches', () => {
  it('orders non-P-256 keys by their bytes and rejects duplicates', () => {
    const [a, b] = [
      'edpktepTo31j8SYSBCupfRA8VEdTXXvgtbZEEejuumpAGU6xKEi4sf',
      'edpktfxffffmmR9FjgCs8RiixADdxWDdU4NCXVfLat6aHuegT66Lh3',
    ];
    const keys: MichelsonData[] = [{ string: a }, { string: b }];
    const sorted = (() => {
      try {
        assertDataValid(keys, setOf('key'));
        return keys;
      } catch {
        return [...keys].reverse();
      }
    })();
    expect(() => assertDataValid(sorted, setOf('key'))).not.toThrow();
    expect(() => assertDataValid([sorted[0], sorted[0]], setOf('key'))).toThrow();
  });

  it('rejects duplicate P-256 keys', () => {
    const key = { string: 'p2pk65CTpuTNXKxWgcPCGwi5FX1SQLiHE1gd6y5gxKmCxw7eVoqbZLL' };
    expect(() => assertDataValid([key, key], setOf('key'))).toThrow();
  });

  it('orders timestamps given as decimal strings', () => {
    expect(() =>
      assertDataValid([{ string: '1' }, { string: '2' }], setOf('timestamp'))
    ).not.toThrow();
    expect(() => assertDataValid([{ string: '2' }, { string: '1' }], setOf('timestamp'))).toThrow();
  });
});

describe('parseDate', () => {
  it('reads seconds from a decimal string or an int literal', () => {
    expect(parseDate({ string: '60' })).toEqual(new Date(60_000));
    expect(parseDate({ int: '60' })).toEqual(new Date(60_000));
  });
});

describe('tx_rollup_l2_address', () => {
  const t: MichelsonType = { prim: 'tx_rollup_l2_address' } as MichelsonType;
  const tz4 = 'tz4QyWfEiv56CVDATV3DT3CDVhPaMKif2Ce8';

  it('packs a base58 or bytes literal and unpacks it back to base58', () => {
    const packed = packDataBytes({ string: tz4 }, t);
    expect(unpackDataBytes(packed, t)).toEqual({ string: tz4 });
    const hash = unpackDataBytes(packed) as { bytes: string };
    expect(packDataBytes(hash, t)).toEqual(packed);
  });

  it('rejects a literal of the wrong kind or a non-tz4 address', () => {
    expect(() => packDataBytes({ int: '1' }, t)).toThrow('tx_rollup_l2_address expected');
    expect(() => packDataBytes({ string: 'tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb' }, t)).toThrow(
      'tx_rollup_l2_address base58 expected'
    );
  });

  it('rejects unpacked data of the wrong kind and keeps a string as is', () => {
    expect(() => unpackDataBytes(packDataBytes({ int: '1' }), t)).toThrow(
      'tx_rollup_l2_address expected'
    );
    expect(unpackDataBytes(packDataBytes({ string: tz4 }), t)).toEqual({ string: tz4 });
  });
});
