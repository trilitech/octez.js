import { vienna } from '../../../test-fixtures/vienna';
import { LocalForger } from '../src/octez.js-local-forging';

// Consensus and companion key updates to a BLS48-581 (tz7) key with its proof, as a Viennanet node
// forges them (test-fixtures/vienna.ts): the key behind the tag 7, the proof as its raw bytes.
describe.each(Object.entries(vienna.bls48.updates))('%s to a tz7 key (protocol Vienna)', (_, u) => {
  const forger = new LocalForger();

  it('forges exactly as the node', async () => {
    expect(await forger.forge(u.operation as any)).toBe(u.forged);
  });

  it('parses the node forging back', async () => {
    expect(await forger.parse(u.forged)).toEqual(u.operation);
  });
});
