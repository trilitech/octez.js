import { statefulAccounts as fixture } from '../../../test-fixtures/stateful-accounts';
import { vienna } from '../../../test-fixtures/vienna';
import {
  addKeyParameter,
  computeAuthenticatorHash,
  computeTzaAddress,
  initialKeyring,
  keyringCodeHash,
  keyringStorage,
  NamedKey,
  packUpgradeConsent,
  removeKeyParameter,
  keyProofOfPossessionMessage,
  verifyKeyProof,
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
  b58Encode,
  PrefixV2,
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

  // Protocol Vienna: every key enters the keyring with its proof of possession, bound to the
  // account and the chain. The %add_key a Viennanet node applied, rebuilt.
  it('builds the parameters of the keyring entrypoints as Vienna', () => {
    const op = vienna.namedKey.addKey;
    const [call] = op.contents as unknown as Transaction[];
    const value = call.parameters!.value as {
      args: [{ string: string }, { args: [{ string: string }, { string: string }] }];
    };
    const [name, [publicKey, proof]] = [
      value.args[0].string,
      value.args[1].args.map((a) => a.string),
    ];
    expect(addKeyParameter({ name, publicKey, proof })).toEqual(call.parameters);
    expect(call.destination).toBe(call.source);
    expect(call.amount).toBe('0');
    expect(
      verifyKeyProof({ chainId: vienna.provenance.chainId, account: call.source, publicKey, proof })
    ).toBe(true);
    expect(
      verifyKeyProof({
        chainId: vienna.provenance.chainId,
        account: vienna.upgrade.account,
        publicKey,
        proof,
      })
    ).toBe(false);
    expect(removeKeyParameter('second')).toEqual({
      entrypoint: 'remove_key',
      value: { string: 'second' },
    });
    // %set_keys takes the same entries, each with its proof.
    expect(setKeysParameter([{ name: 'default', publicKey, proof }])).toEqual({
      entrypoint: 'set_keys',
      value: [call.parameters!.value].map((v) => ({
        ...(v as object),
        args: [{ string: 'default' }, (v as { args: unknown[] }).args[1]],
      })),
    });
    // No proof, or a proof of another scheme, is refused.
    expect(() => addKeyParameter({ name, publicKey })).toThrow(/proof of possession/);
    expect(() => addKeyParameter({ name, publicKey, proof: vienna.slhdsa.signature })).toThrow(
      /not a signature of its scheme/
    );
  });

  // The tza account created on Viennanet (vienna.tza): its Init_account's keyring with the
  // proofs, the address and hash it commits to without them.
  const { init, account, authenticatorHash } = vienna.tza;
  const [created] = init.contents as unknown as [
    InitAccount & {
      initial_keyring: { args: [{ string: string }, { args: { bytes: string }[] }] }[];
    },
  ];
  const proofPrefix = [PrefixV2.Ed25519Signature, PrefixV2.SLHDSASignature];
  const provenKeys: NamedKey[] = vienna.tza.keyring.map(({ name, public_key }, i) => ({
    name,
    publicKey: public_key,
    proof: b58Encode(created.initial_keyring[i].args[1].args[1].bytes, proofPrefix[i]),
  }));

  it('builds the initial keyring of an Init_account as Viennanet', () => {
    expect(initialKeyring(provenKeys)).toEqual(created.initial_keyring);
    expect(computeTzaAddress(provenKeys, created.salt)).toBe(account);
    expect(computeAuthenticatorHash(provenKeys)).toBe(authenticatorHash);
    for (const { publicKey, proof } of provenKeys) {
      expect(
        verifyKeyProof({ chainId: vienna.provenance.chainId, account, publicKey, proof: proof! })
      ).toBe(true);
    }
  });

  it('refuses an initial keyring without its proofs or without an SLH-DSA rescue key', () => {
    expect(() => initialKeyring([provenKeys[0], { ...provenKeys[1], proof: undefined }])).toThrow(
      /proof of possession/
    );
    expect(() => initialKeyring([provenKeys[0]])).toThrow(/rescue_key/);
    expect(() =>
      initialKeyring([provenKeys[0], { ...provenKeys[0], name: RESCUE_KEY_NAME }])
    ).toThrow(/SLH-DSA/);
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
