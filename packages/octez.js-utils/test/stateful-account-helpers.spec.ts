import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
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
  rescueKeyProofMessage,
  setKeysParameter,
  UPGRADER_ADDRESS,
  upgradeConsentStatement,
  upgradeParameter,
  validateKeyName,
  validateKeyring,
  verifyLmsSignature,
  verifyRescueKeyProof,
  verifyUpgradeConsent,
} from '../src/octez.js-utils';

type Transaction = {
  destination: string;
  amount: string;
  parameters: { entrypoint: string; value: unknown };
};
type InitAccount = { authenticator_code_hash: string; initial_storage: unknown; salt: string };
type SetRescueKey = { source: string; public_key: string; proof: string };

const toKeys = (keyring: { name: string; public_key: string }[]): NamedKey[] =>
  keyring.map(({ name, public_key }) => ({ name, publicKey: public_key }));
const [upgradeCall] = fixture.operations.upgrade.contents as unknown as Transaction[];
const [initAccount, initRescueKey] = fixture.operations.initAccount.contents as unknown as [
  InitAccount,
  SetRescueKey,
];
const [setRescueKey] = fixture.operations.setRescueKey.contents as unknown as SetRescueKey[];
const upgradeProof = (
  upgradeCall.parameters.value as { args: [unknown, { args: [{ bytes: string }] }] }
).args[1].args[0].bytes;

describe('keyrings and tza accounts: Octez reference vectors', () => {
  it('computes the code hash of the keyring', () => {
    expect(keyringCodeHash()).toBe(initAccount.authenticator_code_hash);
  });

  it('builds the storage of a keyring as Octez commits it', () => {
    expect(keyringStorage(toKeys(fixture.tzaAccount.keyring))).toEqual(initAccount.initial_storage);
  });

  it.each([
    ['an upgraded account', fixture.upgraded.keyring, fixture.upgraded.authenticatorHash],
    ['an account with four keys', fixture.afterKeys.keyring, fixture.afterKeys.authenticatorHash],
    ['a tza account', fixture.tzaAccount.keyring, fixture.tzaAccount.authenticatorHash],
  ])('computes the authenticator hash of %s', (_, keyring, hash) => {
    expect(computeAuthenticatorHash(toKeys(keyring))).toBe(hash);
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

describe('the upgrade of an account: Octez reference vectors', () => {
  const params = {
    account: fixture.consent.account,
    chainId: fixture.chainId,
    rescuePublicKey: fixture.consent.rescuePublicKey,
  };

  it('builds the consent statement and its packed bytes', () => {
    expect(upgradeConsentStatement(params)).toBe(fixture.consent.statement);
    expect(packUpgradeConsent(params)).toBe(fixture.consent.packed);
  });

  it('verifies the consent signed by the key of the account', () => {
    const { publicKey } = fixture.keys.bootstrap1;
    const { signature } = fixture.consent;
    expect(verifyUpgradeConsent({ ...params, publicKey, signature })).toBe(true);
    expect(
      verifyUpgradeConsent({ ...params, chainId: 'NetXdQprcVkpaWU', publicKey, signature })
    ).toBe(false);
    expect(
      verifyUpgradeConsent({
        ...params,
        rescuePublicKey: fixture.rescueKeys.rescue2,
        publicKey,
        signature,
      })
    ).toBe(false);
    // The key must be the key of the account.
    expect(
      verifyUpgradeConsent({ ...params, publicKey: fixture.keys.second.publicKey, signature })
    ).toBe(false);
  });

  it('builds the call to the upgrader as octez-client', () => {
    expect(upgradeCall.destination).toBe(UPGRADER_ADDRESS);
    expect(upgradeCall.amount).toBe('0');
    expect(
      upgradeParameter({
        rescuePublicKey: fixture.consent.rescuePublicKey,
        rescueProof: upgradeProof,
        consent: fixture.consent.signature,
      })
    ).toEqual(upgradeCall.parameters);
  });

  it('refuses a rescue key or a proof of the wrong format', () => {
    expect(() => upgradeConsentStatement({ ...params, rescuePublicKey: '00' })).toThrow();
    expect(() =>
      upgradeParameter({
        rescuePublicKey: fixture.consent.rescuePublicKey,
        rescueProof: upgradeProof.slice(2),
        consent: fixture.consent.signature,
      })
    ).toThrow();
    expect(() =>
      upgradeConsentStatement({ ...params, account: fixture.tzaAccount.address })
    ).toThrow();
  });

  it('refuses the hash of a post-quantum key, which is no account (tz5, tz6, tz7)', () => {
    for (const account of [
      fixture.keys.mldsa.publicKeyHash,
      fixture.slhdsaKeys['sha2-128s'].publicKeyHash,
      fixture.keys.faest.publicKeyHash,
    ]) {
      expect(() => upgradeConsentStatement({ ...params, account })).toThrow();
    }
  });
});

describe('rescue keys: proofs of possession of Octez', () => {
  const proofs: [string, { account: string; rescuePublicKey: string; proof: string }][] = [
    [
      'the upgrade of an account',
      {
        account: fixture.keys.bootstrap1.publicKeyHash,
        rescuePublicKey: fixture.rescueKeys.rescue1,
        proof: upgradeProof,
      },
    ],
    [
      'the creation of a tza account',
      {
        account: initRescueKey.source,
        rescuePublicKey: initRescueKey.public_key,
        proof: initRescueKey.proof,
      },
    ],
    [
      'Set_rescue_key',
      {
        account: setRescueKey.source,
        rescuePublicKey: setRescueKey.public_key,
        proof: setRescueKey.proof,
      },
    ],
  ];

  it.each(proofs)('verifies the proof of %s', (_, proof) => {
    expect(verifyRescueKeyProof({ chainId: fixture.chainId, ...proof })).toBe(true);
  });

  it.each(proofs)('refuses the proof of %s for another chain, account or message', (_, proof) => {
    expect(verifyRescueKeyProof({ chainId: 'NetXdQprcVkpaWU', ...proof })).toBe(false);
    expect(
      verifyRescueKeyProof({
        chainId: fixture.chainId,
        ...proof,
        account: fixture.keys.second.publicKeyHash,
      })
    ).toBe(false);
    const flipped =
      proof.proof.slice(0, 100) + (proof.proof[100] === '0' ? '1' : '0') + proof.proof.slice(101);
    expect(verifyRescueKeyProof({ chainId: fixture.chainId, ...proof, proof: flipped })).toBe(
      false
    );
  });

  it('binds the message to the chain, the account and the key', () => {
    const message = rescueKeyProofMessage({
      chainId: fixture.chainId,
      account: initRescueKey.source,
      rescuePublicKey: initRescueKey.public_key,
    });
    expect(Buffer.from(message, 'hex').subarray(0, 36).toString()).toBe(
      'Tezos rescue key proof of possession'
    );
    // The domain, the chain (4 bytes), the account (21 bytes, tag 0xff for tza), the key.
    expect(message.length / 2).toBe(36 + 4 + 21 + 56);
    expect(message.slice(80, 82)).toBe('ff');
    expect(verifyLmsSignature(initRescueKey.public_key, initRescueKey.proof, message)).toBe(true);
  });
});
