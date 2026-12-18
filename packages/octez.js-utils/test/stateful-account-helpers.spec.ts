import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import {
  addKeyParameter,
  computeAuthenticatorHash,
  computeTzaAddress,
  isBlsPublicKey,
  keyringBlsProofs,
  keyringCodeHash,
  keyringStorage,
  NamedKey,
  packUpgradeConsent,
  removeKeyParameter,
  keyProofOfPossessionMessage,
  RESCUE_KEY_NAME,
  rescueKeyProofMessage,
  setKeysParameter,
  UPGRADER_ADDRESS,
  upgradeConsentStatement,
  upgradeParameter,
  validateKeyName,
  validateKeyring,
  verifyRescueKeyProof,
  verifyUpgradeConsent,
} from '../src/octez.js-utils';

type InitAccount = { authenticator_code_hash: string; initial_storage: unknown; salt: string };

const toKeys = (keyring: { name: string; public_key: string }[]): NamedKey[] =>
  keyring.map(({ name, public_key }) => ({ name, publicKey: public_key }));
const [initAccount] = fixture.operations.initAccount.contents as unknown as [InitAccount];

describe('keyrings and tza accounts: Octez reference vectors', () => {
  it('computes the code hash of the keyring', () => {
    expect(keyringCodeHash()).toBe(initAccount.authenticator_code_hash);
  });

  it('builds the storage of a keyring as Octez commits it', () => {
    expect(keyringStorage(toKeys(fixture.tzaAccount.keyring))).toEqual(initAccount.initial_storage);
  });

  it('computes the authenticator hash of an upgraded account of Viennanet, all 32 bytes', () => {
    expect(computeAuthenticatorHash(toKeys([...vienna.upgrade.keyring]))).toBe(
      vienna.upgrade.authenticatorHash
    );
  });

  it('computes the address of a tza account from its keyring and salt', () => {
    expect(computeTzaAddress(toKeys(fixture.tzaAccount.keyring), fixture.tzaAccount.salt)).toBe(
      fixture.tzaAccount.address
    );
    expect(initAccount.salt).toBe(fixture.tzaAccount.salt);
    expect(computeTzaAddress(toKeys(fixture.tzaAccount.keyring), '00')).not.toBe(
      fixture.tzaAccount.address
    );
    expect(() => computeTzaAddress(toKeys(fixture.tzaAccount.keyring), '00'.repeat(33))).toThrow();
  });

  it('checks key names and keyrings as Octez', () => {
    expect(() => validateKeyName('default')).not.toThrow();
    expect(() => validateKeyName('a_B-9')).not.toThrow();
    for (const name of ['', 'a'.repeat(32), 'with space', 'a.b', 'a:b', 'é']) {
      expect(() => validateKeyName(name)).toThrow();
    }
    const key = fixture.keys.second.publicKey;
    expect(() => validateKeyring([{ name: 'other', publicKey: key }])).toThrow(/default/);
    expect(() =>
      validateKeyring([
        { name: 'default', publicKey: key },
        { name: 'default', publicKey: key },
      ])
    ).toThrow(/twice/);
    expect(() =>
      validateKeyring(
        Array.from({ length: 11 }, (_, i) => ({ name: i ? `k${i}` : 'default', publicKey: key }))
      )
    ).toThrow();
  });

  it('builds the parameters of the keyring entrypoints as octez-client', () => {
    const [addKey] = fixture.operations.addKey.contents as unknown as Transaction[];
    const [removeKey] = fixture.operations.removeKey.contents as unknown as Transaction[];
    const [setKeys] = fixture.operations.setKeys.contents as unknown as Transaction[];
    expect(addKeyParameter({ name: 'second', publicKey: fixture.keys.second.publicKey })).toEqual(
      addKey.parameters
    );
    expect(removeKeyParameter('mldsa')).toEqual(removeKey.parameters);
    expect(
      setKeysParameter([
        { name: 'default', publicKey: fixture.keys.bootstrap1.publicKey },
        { name: 'second', publicKey: fixture.keys.second.publicKey },
      ])
    ).toEqual(setKeys.parameters);
    // A keyring entrypoint is a call of the account to itself, of 0 tez.
    for (const call of [addKey, removeKey, setKeys]) {
      expect(call.destination).toBe(fixture.keys.bootstrap1.publicKeyHash);
      expect(call.amount).toBe('0');
    }
  });

  // The proof of possession which octez-client signs for the BLS key (as for a tz4 reveal).
  const [initAccountBls] = fixture.operations.initAccountBls.contents as unknown as [
    InitAccount & { bls_proofs: string[] },
  ];
  const blsKey: NamedKey = {
    name: 'bls',
    publicKey: fixture.keys.bls.publicKey,
    blsProof: initAccountBls.bls_proofs[0],
  };

  it('gives a BLS key to the keyring entrypoints with its proof, as octez-client', () => {
    const [addKey] = fixture.operations.addKeyBls.contents as unknown as Transaction[];
    const [setKeys] = fixture.operations.setKeysBls.contents as unknown as Transaction[];
    expect(addKeyParameter(blsKey)).toEqual(addKey.parameters);
    expect(
      setKeysParameter([
        { name: 'default', publicKey: fixture.keys.bootstrap1.publicKey },
        blsKey,
        { name: 'second', publicKey: fixture.keys.second.publicKey },
      ])
    ).toEqual(setKeys.parameters);
    // The keyring refuses a BLS key without proof, and a proof of another key.
    const { blsProof: _, ...withoutProof } = blsKey;
    expect(() => addKeyParameter(withoutProof)).toThrow(/proof of possession/);
    expect(() =>
      addKeyParameter({ ...blsKey, name: 'second', publicKey: fixture.keys.second.publicKey })
    ).toThrow(/not a BLS key/);
    expect(() => addKeyParameter({ ...blsKey, blsProof: fixture.signatures.mldsa })).toThrow();
  });

  it('lists the BLS proofs of an Init_account in the order of the keys', () => {
    const keys: NamedKey[] = [
      { name: 'default', publicKey: fixture.keys.second.publicKey },
      blsKey,
    ];
    expect(keyringBlsProofs(keys)).toEqual(initAccountBls.bls_proofs);
    expect(keyringBlsProofs(toKeys(fixture.tzaAccount.keyring))).toEqual([]);
    expect(initAccount).toMatchObject({ bls_proofs: [] });
    // The proofs are not part of the address or of the keyring.
    expect(computeTzaAddress(keys, fixture.tzaAccount3.salt)).toBe(fixture.tzaAccount3.address);
    expect(keyringStorage(keys)).toEqual(initAccountBls.initial_storage);
    expect(isBlsPublicKey(fixture.keys.bls.publicKey)).toBe(true);
    expect(isBlsPublicKey(fixture.keys.second.publicKey)).toBe(false);
    expect(() => keyringBlsProofs([keys[0], { ...blsKey, blsProof: undefined }])).toThrow(
      /proof of possession/
    );
  });
});

describe('the upgrade of an account: the upgrade of Viennanet', () => {
  const u = vienna.upgrade;
  const params = { account: u.account, chainId: u.chainId, rescuePublicKey: u.rescuePublicKey };

  it('builds the acknowledgment statement and its packed bytes', () => {
    expect(upgradeConsentStatement(params)).toBe(u.statement);
    expect(packUpgradeConsent(params)).toBe(u.packedStatement);
  });

  it('verifies the acknowledgment signed by the key of the account', () => {
    const { publicKey, acknowledgment: signature } = u;
    expect(verifyUpgradeConsent({ ...params, publicKey, signature })).toBe(true);
    expect(
      verifyUpgradeConsent({ ...params, chainId: 'NetXdQprcVkpaWU', publicKey, signature })
    ).toBe(false);
    expect(
      verifyUpgradeConsent({
        ...params,
        rescuePublicKey: vienna.slhdsa.publicKey,
        publicKey,
        signature,
      })
    ).toBe(false);
    // The key must be the key of the account.
    expect(
      verifyUpgradeConsent({ ...params, publicKey: fixture.keys.second.publicKey, signature })
    ).toBe(false);
  });

  it('builds the call to the upgrader which Viennanet applied', () => {
    expect(
      upgradeParameter({
        rescuePublicKey: u.rescuePublicKey,
        rescueProof: u.rescueProof,
        consent: u.acknowledgment,
      })
    ).toEqual(u.parameter);
    expect(u.keyring).toEqual([
      { name: 'default', public_key: u.publicKey },
      { name: RESCUE_KEY_NAME, public_key: u.rescuePublicKey },
    ]);
    expect(UPGRADER_ADDRESS).toBe('KT1UpgradeToStatefuLAccountNow2YZN5k');
  });

  it('refuses a rescue key or a proof which is not SLH-DSA', () => {
    expect(() => upgradeConsentStatement({ ...params, rescuePublicKey: u.publicKey })).toThrow();
    expect(() =>
      upgradeParameter({
        rescuePublicKey: u.rescuePublicKey,
        rescueProof: u.acknowledgment,
        consent: u.acknowledgment,
      })
    ).toThrow();
    expect(() =>
      upgradeConsentStatement({ ...params, account: fixture.tzaAccount.address })
    ).toThrow();
  });

  it('refuses the hash of a post-quantum key, which is no account (tz5, tz6)', () => {
    for (const account of [fixture.keys.mldsa.publicKeyHash, vienna.slhdsa.publicKeyHash]) {
      expect(() => upgradeConsentStatement({ ...params, account })).toThrow();
    }
  });
});

describe('rescue keys: the proof of possession of the upgrade of Viennanet', () => {
  const u = vienna.upgrade;
  const proof = {
    chainId: u.chainId,
    account: u.account,
    rescuePublicKey: u.rescuePublicKey,
    proof: u.rescueProof,
  };

  it('verifies the proof which Viennanet accepted', () => {
    expect(verifyRescueKeyProof(proof)).toBe(true);
  });

  it('refuses it for another chain, account or key', () => {
    expect(verifyRescueKeyProof({ ...proof, chainId: 'NetXdQprcVkpaWU' })).toBe(false);
    expect(verifyRescueKeyProof({ ...proof, account: fixture.keys.second.publicKeyHash })).toBe(
      false
    );
    expect(verifyRescueKeyProof({ ...proof, rescuePublicKey: vienna.slhdsa.publicKey })).toBe(
      false
    );
    expect(verifyRescueKeyProof({ ...proof, proof: vienna.slhdsa.signature })).toBe(false);
  });

  it('binds the message to the chain, the account and the key, as any key entering a keyring', () => {
    const message = rescueKeyProofMessage(proof);
    expect(message).toBe(keyProofOfPossessionMessage({ ...proof, publicKey: u.rescuePublicKey }));
    expect(Buffer.from(message, 'hex').subarray(0, 25).toString()).toBe(
      'Tezos proof of possession'
    );
    // The label, the chain (4 bytes), the account (21 bytes, tag 0x00 for tz1), the key (tag 5
    // and 32 bytes).
    expect(message.length / 2).toBe(25 + 4 + 21 + 33);
    expect(message.slice(58, 60)).toBe('00');
    expect(message.slice(100, 102)).toBe('05');
  });
});
