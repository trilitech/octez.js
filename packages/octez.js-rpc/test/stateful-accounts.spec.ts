import { vi, type Mock } from 'vitest';
import { RpcClient, RpcClientCache } from '../src/octez.js-rpc';
import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';

describe('RPCs of stateful accounts', () => {
  let client: RpcClient;
  let httpBackend: { createRequest: Mock };
  const account = fixture.keys.bootstrap1.publicKeyHash;
  const tza = fixture.tzaAccount.address;

  beforeEach(() => {
    httpBackend = { createRequest: vi.fn() };
    client = new RpcClient('root', 'test', httpBackend as any);
  });

  it.each([
    ['getAuthenticatorHash', 'authenticator_hash', fixture.upgraded.authenticatorHash],
    ['getAuthenticatorKeys', 'authenticator_keys', fixture.upgraded.keyring],
    ['getRescueKey', 'rescue_key', fixture.upgraded.rescueKey],
  ] as const)('%s queries the %s of an account', async (method, path, response) => {
    httpBackend.createRequest.mockResolvedValue(response);
    await expect(client[method](account)).resolves.toEqual(response);
    expect(httpBackend.createRequest.mock.calls[0][0]).toEqual({
      method: 'GET',
      url: `root/chains/test/blocks/head/context/contracts/${account}/${path}`,
    });
  });

  it('accepts tza addresses', async () => {
    httpBackend.createRequest.mockResolvedValue(fixture.tzaAccount.authenticatorHash);
    await expect(client.getAuthenticatorHash(tza, { block: 'head~1' })).resolves.toBe(
      fixture.tzaAccount.authenticatorHash
    );
    expect(httpBackend.createRequest.mock.calls[0][0].url).toBe(
      `root/chains/test/blocks/head~1/context/contracts/${tza}/authenticator_hash`
    );
  });

  it('queries the address of the upgrader', async () => {
    httpBackend.createRequest.mockResolvedValue(fixture.upgrader);
    await expect(client.getUpgraderContractHash()).resolves.toBe(fixture.upgrader);
    expect(httpBackend.createRequest.mock.calls[0][0]).toEqual({
      method: 'GET',
      url: 'root/chains/test/blocks/head/context/upgrader/contract_hash',
    });
  });

  it('asks whether a rescue key was provisioned, with the key as body', async () => {
    httpBackend.createRequest.mockResolvedValue(true);
    await expect(client.isRescueKeyProvisioned(fixture.rescueKeys.rescue2)).resolves.toBe(true);
    expect(httpBackend.createRequest.mock.calls[0]).toEqual([
      {
        method: 'POST',
        url: 'root/chains/test/blocks/head/context/rescue_keys/provisioned',
      },
      fixture.rescueKeys.rescue2,
    ]);
  });

  describe('RpcClientCache', () => {
    it('caches the keyring of an account per block, but not whether a key was provisioned', async () => {
      httpBackend.createRequest.mockResolvedValue(fixture.upgraded.keyring);
      const cache = new RpcClientCache(client);
      await cache.getAuthenticatorKeys(account);
      await cache.getAuthenticatorKeys(account);
      expect(httpBackend.createRequest).toHaveBeenCalledTimes(1);

      httpBackend.createRequest.mockResolvedValue(false);
      await cache.isRescueKeyProvisioned(fixture.rescueKeys.rescue3);
      await cache.isRescueKeyProvisioned(fixture.rescueKeys.rescue3);
      expect(httpBackend.createRequest).toHaveBeenCalledTimes(3);
    });
  });
});
