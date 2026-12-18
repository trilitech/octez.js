import { HttpResponseError } from '@tezos-x/octez.js-http-utils';
import { CONFIGS } from '../config';
import { commonCases, tallinnCases } from '../data/allTestsCases';
import { LocalForger, ProtocolsHash } from '@tezos-x/octez.js-local-forging';
import { TezosToolkit, Protocols } from '@tezos-x/octez.js';
import { rethrowInfrastructureRpcError } from '../test-helpers/rpc-error-assertions';

CONFIGS().forEach(({ rpc, protocol }) => {
  const Tezos = new TezosToolkit(rpc);
  // INDEX_ADDRESS / GET_ADDRESS_INDEX ops (tallinnCases) exist from Tallinn
  // onward, so they're exercised on any lane running Tallinn or later
  // (shadownet/ushuaianet on Ushuaia or Ushuaia2 and weeklynet on alpha are the active lanes here).
  const indexAddressProtocols =
    protocol === Protocols.PsUshuai ||
    protocol === Protocols.PtUSHuaiA ||
    protocol === Protocols.ProtoALpha
      ? test
      : test.skip;

  describe(`Test local forger: ${rpc}`, () => {
    // all protocols
    commonCases.forEach(({ name, operation, expected }) => {
      it(`Verify that .forge for local forge will return same result as for network forge for rpc: ${name} (${rpc})`, async () => {
        const localForger = new LocalForger(protocol as unknown as ProtocolsHash);
        if (
          name.includes('with proof edsig(tz1)') ||
          name.includes('with proof spsig(tz2)') ||
          name.includes('with proof p2sig(tz3)')
        ) {
          // The forger encodes a non-BLS proof (protocol Vienna requires one for every consensus
          // and companion key); the protocols tested here refuse it.
          await localForger.forge(operation);
          try {
            await Tezos.rpc.forgeOperations(operation);
            expect.fail('Expected forgeOperations to reject invalid proof operations');
          } catch (error) {
            rethrowInfrastructureRpcError(error);
            expect(error).toBeInstanceOf(HttpResponseError);
            expect((error as HttpResponseError).status).toBeGreaterThanOrEqual(400);
            expect((error as HttpResponseError).status).toBeLessThan(500);
          }
        } else {
          const result = await localForger.forge(operation);
          const rpcResult = await Tezos.rpc.forgeOperations(operation);
          expect(result).toEqual(rpcResult);
          expect(await localForger.parse(result)).toEqual(expected || operation);
        }
      });
    });

    tallinnCases.forEach(({ name, operation }) => {
      indexAddressProtocols(
        `Verify that .forge for local forge will return same result as for network forge for rpc: ${name} (${rpc})`,
        async () => {
          const localForger = new LocalForger(protocol as unknown as ProtocolsHash);
          const result = await localForger.forge(operation);
          const rpcResult = await Tezos.rpc.forgeOperations(operation);
          expect(result).toEqual(rpcResult);
          expect(await localForger.parse(result)).toEqual(operation);
        }
      );
    });
  });
});
