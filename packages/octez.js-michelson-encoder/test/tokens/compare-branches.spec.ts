import { createToken } from '../../src/tokens/createToken';
import { ChainIDToken } from '../../src/tokens/chain-id';
import { OptionToken } from '../../src/tokens/option';
import { SignatureToken } from '../../src/tokens/signature';

describe('comparison and decoding branches', () => {
  it('orders chain ids by their bytes', () => {
    const token = new ChainIDToken({ prim: 'chain_id', args: [], annots: [] }, 0, null as any);
    expect(token.compare('NetXdQprcVkpaWU', 'NetXdQprcVkpaWU')).toBe(0);
    expect(Math.sign(token.compare('NetXdQprcVkpaWU', 'NetXnHfVqm9iesp'))).toBe(
      -Math.sign(token.compare('NetXnHfVqm9iesp', 'NetXdQprcVkpaWU'))
    );
  });

  describe('signature', () => {
    const token = new SignatureToken({ prim: 'signature', args: [], annots: [] }, 0, null as any);
    const sig =
      'sigb1FKPeiRgPApxqBMpyBSMpwgnbzhaMcqQcTVwMz82MSzNLBrmRUuVZVgWTBFGcoWQcjTyhfJaxjFtfvB6GGHkfwpxBkFd';

    it('decodes ML-DSA-44 signature bytes to base58', () => {
      const decoded = token.Execute({ bytes: '00'.repeat(2420) });
      expect(decoded).not.toBe('00'.repeat(2420));
      expect(token.compare(decoded, decoded)).toBe(0);
    });

    it('compares equal signatures as equal', () => {
      expect(token.compare(sig, sig)).toBe(0);
    });
  });

  describe('option', () => {
    const token = createToken({ prim: 'option', args: [{ prim: 'int' }] }, 0) as OptionToken;

    it('compares two None values as equal', () => {
      expect(token.compare(null, undefined)).toBe(0);
    });

    it('unwraps a single-element array around a non-collection value', () => {
      expect(token.compare({ Some: ['1'] }, { Some: '1' })).toBe(0);
      expect(token.compare(['1'], ['2'])).toBeLessThan(0);
    });
  });
});
