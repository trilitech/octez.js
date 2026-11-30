import { Protocols, protocols } from '../src/constants';

describe('Protocol constants', () => {
  it('registers Ushuaia2 (026)', () => {
    expect(Protocols.PtUSHuaiA).toBe('PtUSHuaiA2pg9vB3Lruk6qkuvu55J41qxECxUuNRXj3HDFmykQy');
    expect(protocols['026']).toEqual([Protocols.PtUSHuaiA]);
  });
});
