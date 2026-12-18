import BigNumber from 'bignumber.js';
import {
  encodeOperationSignature,
  localForger,
  parseSignedOperation,
} from '@tezos-x/octez.js-local-forging';
import {
  NamedKeySignature,
  OperationContents,
  OperationContentsAndResult,
  OpKind,
  RpcClient,
} from '@tezos-x/octez.js-rpc';
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { forAuthSignedSuffix } from '@tezos-x/octez.js-local-forging';
import {
  b58DecodeAndCheckPrefix,
  b58Encode,
  computeAuthenticatorHash,
  encodeKey,
  NamedKey,
  PrefixV2,
  verifySignature,
} from '@tezos-x/octez.js-utils';
import { vienna } from '../../../test-fixtures/vienna';
import { blake2b } from '@noble/hashes/blake2.js';
import { statefulAccounts as alpha } from '../../../test-fixtures/stateful-accounts';
import { Context } from '../src/context';
import { Protocols } from '../src/constants';
import {
  getOperationSigning,
  hasStatefulAccounts,
  operationSignatureSize,
  signOperation,
  simulationSignature,
  StatefulAccountSignerError,
} from '../src/signer/named-key-signing';
import { TezosToolkit } from '../src/octez';
import { ContractMethodObject } from '../src/contract/contract-methods/contract-method-object-param';
import { StatefulAccountSigner } from '../src/signer/stateful-account-signer';
import { createInitAccountOperation } from '../src/contract/prepare';
import { proveKeyringBlsKeys } from '../src/signer/keyring-bls-proofs';
import { Signer } from '@tezos-x/octez.js-core';

// The fixture was made on protocol Alpha, whose authenticator hashes are 20 bytes; Vienna's are
// 32. The logic tested here does not depend on the hash, so the fixture's hashes are widened and
// its named-key signatures are checked by verification rather than byte for byte (the bytes of
// Vienna's named-key signatures are checked on Viennanet's own operations in local-forging).
// `unsignedHex` keeps the unsigned operation, cut from the Alpha bytes.
const widen = (hash: unknown) =>
  typeof hash === 'string' && /^[0-9a-f]{40}$/.test(hash) ? hash.padEnd(64, '0') : hash;
function viennaize<T>(value: T): T {
  if (Array.isArray(value)) return value.map(viennaize) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [
      k,
      k === 'authenticatorHash' || k === 'authenticator_hash' ? widen(v) : viennaize(v),
    ])
  ) as T;
}
const fixture = (() => {
  const f = viennaize(alpha);
  // FAEST and Alpha's SLH-DSA signatures are not Vienna's: those operations are not used.
  for (const [name, op] of Object.entries(alpha.operations).filter(
    ([name]) => name !== 'namedFaest' && name !== 'namedSlhdsa'
  )) {
    // The length of the Alpha element: Vienna's, less 12 bytes (a case byte and a 32-byte hash
    // for an option byte and a 20-byte hash) or less 32 (for the option byte of no hash).
    const sig = op.signature as string | NamedKeySignature;
    const length =
      typeof sig === 'string'
        ? encodeOperationSignature(sig).length
        : encodeOperationSignature({
            ...sig,
            authenticator_hash: (widen(sig.authenticator_hash) as string) ?? '00'.repeat(32),
          }).length - (sig.authenticator_hash === undefined ? 64 : 24);
    (f.operations[name as keyof typeof f.operations] as { unsignedHex?: string }).unsignedHex =
      op.signed.slice(0, op.signed.length - length);
  }
  return f;
})();

type Operation = (typeof fixture.operations)[keyof typeof fixture.operations];

// Octez shows a 64-byte signature as a generic `sig...`, the signer as `edsig...`: the same bytes.
const sameSignature = (a: unknown, b: string | NamedKeySignature) => {
  const raw = (sig: string) => Buffer.from(b58DecodeAndCheckPrefix(sig)[0]).toString('hex');
  if (typeof a === 'string' || typeof b === 'string') {
    return typeof a === 'string' && typeof b === 'string' && raw(a) === raw(b);
  }
  const x = a as NamedKeySignature;
  return (
    x.key_name === b.key_name &&
    x.authenticator_hash === b.authenticator_hash &&
    raw(x.signature) === raw(b.signature)
  );
};
type Keyring = { name: string; public_key: string }[] | null;

// The keyring an Init_account at the head of `op` commits to.
const initKeyring = (op: Operation): NamedKey[] =>
  (
    (op.contents[0] as { initial_storage?: { args: { string?: string; bytes?: string }[] }[] })
      .initial_storage ?? []
  ).map(({ args: [name, key] }) => ({
    name: name.string!,
    publicKey: key.string ?? encodeKey(key.bytes!),
  }));
const unsigned = (op: Operation) => (op as { unsignedHex?: string }).unsignedHex!;

function setup({
  secretKey,
  hash,
  keyring,
  statefulProtocol = true,
}: {
  secretKey: string;
  hash: string | null;
  keyring: Keyring;
  statefulProtocol?: boolean;
}) {
  const rpc = new RpcClient('http://unused.invalid');
  const context = new Context(rpc, new InMemorySigner(secretKey), Protocols.ProtoALpha);
  context.forger = localForger;
  const getHash = vi.spyOn(rpc, 'getAuthenticatorHash').mockResolvedValue(hash);
  const getKeys = vi.spyOn(rpc, 'getAuthenticatorKeys').mockResolvedValue(keyring);
  vi.spyOn(context.readProvider, 'getChainId').mockResolvedValue(fixture.chainId);
  if (!statefulProtocol) {
    vi.spyOn(rpc, 'getUpgraderContractHash').mockRejectedValue(new Error('404'));
  }
  vi.spyOn(context.readProvider, 'getProtocolConstants').mockResolvedValue(
    (statefulProtocol
      ? {
          stateful_account_required: false,
          stateful_account_required_for_delegates: false,
          legacy_implicit_creation_disabled: false,
        }
      : {}) as never
  );
  return { context, rpc, getHash, getKeys };
}

describe('protocols with stateful accounts', () => {
  afterEach(() => vi.restoreAllMocks());

  // Through the real read provider: only the RPC replies are mocked, as a node answers them.
  // Alpha says so in its constants; Vienna has no such constant, but answers the address of
  // the upgrader, which a node of a protocol without stateful accounts does not have (404).
  it.each([
    [
      'has them when its constants carry their flags (Alpha)',
      { stateful_account_required: false },
      undefined,
      true,
    ],
    [
      'has them when its node knows the upgrader (Vienna)',
      {},
      'KT1UpgradeToStatefuLAccountNow2YZN5k',
      true,
    ],
    ['has none otherwise', {}, undefined, false],
  ])('a protocol %s', async (_, flags, upgrader, expected) => {
    const rpc = new RpcClient('http://unused.invalid');
    const context = new Context(rpc, undefined, Protocols.ProtoALpha);
    const askUpgrader = vi.spyOn(rpc, 'getUpgraderContractHash');
    if (upgrader === undefined) {
      askUpgrader.mockRejectedValue(new Error('Http error response: (404)'));
    } else {
      askUpgrader.mockResolvedValue(upgrader);
    }
    vi.spyOn(rpc, 'getConstants').mockResolvedValue({
      hard_gas_limit_per_operation: new BigNumber(1040000),
      hard_gas_limit_per_block: new BigNumber(1733333),
      hard_storage_limit_per_operation: new BigNumber(60000),
      cost_per_byte: new BigNumber(250),
      smart_rollup_origination_size: 6314,
      ...flags,
    } as never);
    expect(await hasStatefulAccounts(context)).toBe(expected);
    // The answer is kept: the node is not asked again for a while.
    expect(await hasStatefulAccounts(context)).toBe(expected);
    expect(askUpgrader.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('named-key signatures of stateful accounts', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    [
      'by the default key of an upgraded account',
      fixture.operations.defaultKey,
      fixture.keys.bootstrap1.secretKey,
      fixture.upgraded,
    ],
    [
      'by another key of the keyring (its name is that of the key of the signer)',
      fixture.operations.namedEd25519,
      fixture.keys.second.secretKey,
      fixture.afterKeys,
    ],
    [
      'of a tza account',
      fixture.operations.fromTza,
      fixture.keys.second.secretKey,
      fixture.tzaAccount,
    ],
    // A delegate whose default key is the key of its address votes with a plain signature.
    [
      'a vote by the key of the address',
      fixture.operations.proposalsPlain,
      fixture.keys.bootstrap1.secretKey,
      fixture.afterKeys,
    ],
    [
      'a vote by another key of the keyring',
      fixture.operations.proposalsNamed,
      fixture.keys.second.secretKey,
      fixture.afterKeys,
    ],
    // The batch which creates a tza account: plain by its default key, else without hash.
    [
      'the creation of a tza account by its default key',
      fixture.operations.initAccount,
      fixture.keys.second.secretKey,
      { authenticatorHash: null, keyring: null },
    ],
    [
      'the creation of a tza account by another key',
      fixture.operations.initAccountNamed,
      fixture.keys.third.secretKey,
      { authenticatorHash: null, keyring: null },
    ],
  ])('signs as octez-client, %s', async (_, op, secretKey, account) => {
    const { context } = setup({
      secretKey,
      hash: account.authenticatorHash,
      keyring: account.keyring,
    });
    const result = await signOperation(context, unsigned(op), op.contents as OperationContents[]);
    const expected = op.signature as string | NamedKeySignature;
    if (typeof expected === 'string') {
      // A plain signature, as before: Ed25519 is deterministic, the very bytes octez-client injects.
      expect(result.sbytes).toBe(op.signed);
      expect(sameSignature(result.signature, expected)).toBe(true);
      return;
    }
    // A named-key signature: the same hash (that of the keyring, for a tza creation) and name, by
    // the signer's key over the operation and Vienna's suffix, forged and parsed back.
    const named = result.signature as NamedKeySignature;
    expect(named.key_name).toBe(expected.key_name);
    expect(named.authenticator_hash).toBe(
      expected.authenticator_hash ?? computeAuthenticatorHash(initKeyring(op))
    );
    const publicKey = await new InMemorySigner(secretKey).publicKey();
    const suffix = forAuthSignedSuffix({
      chainId: fixture.chainId,
      authenticatorHash: named.authenticator_hash,
      keyName: named.key_name,
    });
    expect(
      verifySignature(unsigned(op) + suffix, publicKey, named.signature, new Uint8Array([3]))
    ).toBe(true);
    // A 64-byte signature parses back as a generic `sig...`: the same bytes.
    const parsed = parseSignedOperation(result.sbytes);
    expect(parsed.contents).toEqual(op.contents);
    expect(sameSignature(parsed.signature, named)).toBe(true);
  });

  it.each([
    [
      'an operation of a stateful account',
      fixture.operations.setRescueKey,
      'bootstrap1',
      fixture.afterKeys,
    ],
    ['the creation of a tza account', fixture.operations.initAccount, 'second', null],
    [
      'the creation of a tza account by another key',
      fixture.operations.initAccountNamed,
      'third',
      null,
    ],
  ] as const)(
    'simulates %s with the dummy signature of octez-client',
    async (_, op, signer, account) => {
      const { context } = setup({
        secretKey: fixture.keys[signer].secretKey,
        hash: account?.authenticatorHash ?? null,
        keyring: account?.keyring ?? null,
      });
      const contents = op.contents as OperationContents[];
      const expected = fixture.simulation[
        op === fixture.operations.setRescueKey
          ? 'setRescueKey'
          : op === fixture.operations.initAccount
            ? 'initAccount'
            : 'initAccountNamed'
      ] as NamedKeySignature;
      const signing = await getOperationSigning(context, contents, undefined, () =>
        context.signer.publicKey()
      );
      // Vienna: the creation of a tza account by another key carries the hash of its keyring.
      expect(simulationSignature(signing, expected.signature)).toEqual(
        expected.authenticator_hash === undefined && op !== fixture.operations.initAccount
          ? { ...expected, authenticator_hash: computeAuthenticatorHash(initKeyring(op)) }
          : expected
      );
    }
  );

  it('does not ask the signer for its key to sign the operations of other accounts', async () => {
    const { context, getKeys } = setup({
      secretKey: fixture.keys.second.secretKey,
      hash: null,
      keyring: null,
    });
    const publicKey = vi.spyOn(context.signer, 'publicKey');
    const signing = await getOperationSigning(
      context,
      fixture.operations.toTza.contents as OperationContents[],
      undefined,
      () => context.signer.publicKey()
    );
    expect(signing).toEqual({ form: 'plain' });
    expect(publicKey).not.toHaveBeenCalled();
    expect(getKeys).not.toHaveBeenCalled();
  });

  it('signs with an ML-DSA-44 key of the keyring, over the named-key suffix', async () => {
    const op = fixture.operations.namedMldsa;
    const { context } = setup({
      secretKey: fixture.keys.mldsa.secretKey,
      hash: fixture.afterKeys.authenticatorHash,
      keyring: fixture.afterKeys.keyring,
    });
    const { sbytes, signature } = await signOperation(
      context,
      unsigned(op),
      op.contents as OperationContents[]
    );
    const named = signature as NamedKeySignature;
    expect(named.key_name).toBe('mldsa');
    expect(named.authenticator_hash).toBe(fixture.afterKeys.authenticatorHash);
    // ML-DSA signing is randomized: check the signature and the envelope, not the bytes.
    const suffix = forAuthSignedSuffix({
      chainId: fixture.chainId,
      authenticatorHash: named.authenticator_hash,
      keyName: named.key_name,
    });
    expect(
      verifySignature(
        unsigned(op) + suffix,
        fixture.keys.mldsa.publicKey,
        named.signature,
        new Uint8Array([3])
      )
    ).toBe(true);
    expect(parseSignedOperation(sbytes)).toEqual({
      branch: op.branch,
      contents: op.contents,
      signature,
    });
    // Vienna's element is 12 bytes longer: a case byte, and a 32-byte hash for Alpha's option
    // byte and 20-byte hash.
    expect(sbytes.length).toBe(op.signed.length + 24);
  });

  it('signs the operations of other accounts as before', async () => {
    const op = fixture.operations.toTza;
    const { context, getKeys } = setup({
      secretKey: fixture.keys.second.secretKey,
      hash: null,
      keyring: null,
    });
    const { signature } = await signOperation(
      context,
      unsigned(op),
      op.contents as OperationContents[]
    );
    expect(typeof signature).toBe('string');
    expect(getKeys).not.toHaveBeenCalled();
  });

  it('does not ask about user accounts on protocols without stateful accounts', async () => {
    const op = fixture.operations.toTza;
    const { context, getHash } = setup({
      secretKey: fixture.keys.second.secretKey,
      hash: fixture.upgraded.authenticatorHash,
      keyring: fixture.upgraded.keyring,
      statefulProtocol: false,
    });
    await signOperation(context, unsigned(op), op.contents as OperationContents[]);
    expect(getHash).not.toHaveBeenCalled();
  });

  it('refuses to sign when the key of the signer is not in the keyring', async () => {
    const op = fixture.operations.defaultKey;
    const { context } = setup({
      secretKey: fixture.keys.second.secretKey,
      hash: fixture.upgraded.authenticatorHash,
      keyring: fixture.upgraded.keyring,
    });
    await expect(
      signOperation(context, unsigned(op), op.contents as OperationContents[])
    ).rejects.toThrow(StatefulAccountSignerError);
  });

  it('refuses an explicit key name which is not the key of the signer', async () => {
    const op = fixture.operations.namedEd25519;
    const { context } = setup({
      secretKey: fixture.keys.second.secretKey,
      hash: fixture.afterKeys.authenticatorHash,
      keyring: fixture.afterKeys.keyring,
    });
    await expect(
      signOperation(context, unsigned(op), op.contents as OperationContents[], 'default')
    ).rejects.toThrow(/not the key of the signer/);
    await expect(
      signOperation(context, unsigned(op), op.contents as OperationContents[], 'missing')
    ).rejects.toThrow(/no key named "missing"/);
  });

  // FAEST (Alpha only) and SLH-DSA named-key signatures are Alpha's vectors; Vienna's come with
  // its named-key signing.
  it.each(
    Object.entries(fixture.operations).filter(
      ([name]) => name !== 'namedFaest' && name !== 'namedSlhdsa'
    )
  )('computes the size of the signature of %s as Vienna forges it', (_, op) => {
    const given = op.signature as string | NamedKeySignature;
    if (typeof given === 'string') {
      return;
    }
    // The size does not depend on the hash's value; a tza creation carries one too in Vienna.
    const signature = { ...given, authenticator_hash: given.authenticator_hash ?? '00'.repeat(32) };
    const size = encodeOperationSignature(signature).length / 2;
    const keyOfName: Record<string, string> = {
      default:
        op === fixture.operations.fromTza
          ? fixture.keys.second.publicKey
          : fixture.keys.bootstrap1.publicKey,
      second: fixture.keys.second.publicKey,
      faest: fixture.keys.faest.publicKey,
      mldsa: fixture.keys.mldsa.publicKey,
      slhdsa: fixture.slhdsaKeys['sha2-128s'].publicKey,
      alt: fixture.keys.third.publicKey,
    };
    const key = keyOfName[signature.key_name];
    expect(
      operationSignatureSize(key, {
        authenticatorHash: signature.authenticator_hash,
        keyName: signature.key_name,
      })
    ).toBe(size);
  });
});

// The transfer a Viennanet node applied, signed by the key named "second" of an upgraded account
// (vienna.namedKey.sendNamed). That key was removed from the keyring afterwards (remove_key
// oonNJ5QBuUutgvmPj5BmXj8W8z4wsx7HRkdRuK3rpKCHhNRhpbp), so its secret, a test key, is harmless.
const viennaSecondKey = 'edsk44YtNGYn1qAhhYnBWAjFhZVTeEcM9du9T3Dr4JFnHFgpUTipeU';

describe('named-key signatures of protocol Vienna', () => {
  afterEach(() => vi.restoreAllMocks());

  it('signs a transfer by another key of the keyring: the very bytes Viennanet applied', async () => {
    const op = vienna.namedKey.sendNamed;
    const expected = op.signature as NamedKeySignature;
    const rpc = new RpcClient('http://unused.invalid');
    const context = new Context(rpc, new InMemorySigner(viennaSecondKey), Protocols.ProtoALpha);
    context.forger = localForger;
    vi.spyOn(rpc, 'getAuthenticatorHash').mockResolvedValue(expected.authenticator_hash);
    vi.spyOn(rpc, 'getAuthenticatorKeys').mockResolvedValue(op.keyring as never);
    vi.spyOn(context.readProvider, 'getChainId').mockResolvedValue(vienna.provenance.chainId);
    vi.spyOn(context.readProvider, 'getProtocolConstants').mockResolvedValue({
      stateful_account_required: false,
    } as never);
    const contents = op.contents as unknown as OperationContents[];
    const forged = await localForger.forge({ branch: op.branch, contents });
    const { sbytes, signature } = await signOperation(context, forged, contents);
    expect(sameSignature(signature, expected)).toBe(true);
    // Ed25519 is deterministic: the operation hash the chain gave it.
    expect(
      b58Encode(blake2b(Buffer.from(sbytes, 'hex'), { dkLen: 32 }), PrefixV2.OperationHash)
    ).toBe(op.hash);
  });
});

describe('operations of stateful accounts through the toolkit', () => {
  afterEach(() => vi.restoreAllMocks());

  function applied(contents: OperationContents[] = []): OperationContentsAndResult[] {
    return contents.map((content) => ({
      ...content,
      metadata: { operation_result: { status: 'applied', consumed_milligas: '2500000' } },
    })) as OperationContentsAndResult[];
  }

  it('simulates with a dummy named-key signature, prices the real one and injects it', async () => {
    const op = fixture.operations.namedEd25519;
    const [transaction] = op.contents as { destination: string; amount: string }[];
    const rpc = new RpcClient('http://unused.invalid');
    const Tezos = new TezosToolkit(rpc);
    Tezos.setSignerProvider(new InMemorySigner(fixture.keys.second.secretKey));
    Tezos.setForgerProvider(localForger);
    const account = fixture.keys.bootstrap1.publicKeyHash;
    vi.spyOn(rpc, 'getAuthenticatorHash').mockResolvedValue(fixture.afterKeys.authenticatorHash);
    vi.spyOn(rpc, 'getAuthenticatorKeys').mockResolvedValue(fixture.afterKeys.keyring);
    const context = (Tezos as unknown as { _context: Context })._context;
    vi.spyOn(context.readProvider, 'getChainId').mockResolvedValue(fixture.chainId);
    vi.spyOn(context.readProvider, 'getBlockHash').mockResolvedValue(op.branch);
    vi.spyOn(context.readProvider, 'getNextProtocol').mockResolvedValue(Protocols.ProtoALpha);
    vi.spyOn(context.readProvider, 'getCounter').mockResolvedValue('3');
    vi.spyOn(context.readProvider, 'isAccountRevealed').mockResolvedValue(true);
    vi.spyOn(context.readProvider, 'getProtocolConstants').mockResolvedValue({
      hard_gas_limit_per_operation: new BigNumber(1040000),
      hard_gas_limit_per_block: new BigNumber(5200000),
      hard_storage_limit_per_operation: new BigNumber(60000),
      cost_per_byte: new BigNumber(250),
      stateful_account_required: false,
    } as never);
    vi.spyOn(rpc, 'getMempoolFilter').mockRejectedValue(new Error('no filter'));
    const simulate = vi
      .spyOn(rpc, 'simulateOperation')
      .mockImplementation(async ({ operation }) => ({ contents: applied(operation.contents) }));
    const preapply = vi
      .spyOn(rpc, 'preapplyOperations')
      .mockImplementation(async (operations) =>
        operations.map((operation) => ({ contents: applied(operation.contents) }))
      );
    const inject = vi
      .spyOn(rpc, 'injectOperation')
      .mockResolvedValue('oo6JPEAy8VuMRGaFuMmLNFFGdJgiaKfnmT1CpHJfKP3Ye5ZahiP');

    const estimate = await Tezos.estimate.transfer({
      source: account,
      to: transaction.destination,
      amount: Number(transaction.amount),
      mutez: true,
    });
    // As octez-client: the hash and the name of the key which will sign, a dummy signature.
    expect(simulate.mock.calls[0][0].operation.signature).toMatchObject({
      authenticator_hash: fixture.afterKeys.authenticatorHash,
      key_name: 'second',
    });
    const forged = await localForger.forge({
      branch: simulate.mock.calls[0][0].operation.branch as string,
      contents: simulate.mock.calls[0][0].operation.contents as OperationContents[],
    });
    // The signature of the key named "second": 0xfe, the case byte, the 32-byte hash, the name
    // and its length, the presence byte, the Ed25519 signature.
    expect(estimate.opSize).toBe(forged.length / 2 + 64 + 4 + 'second'.length + 32);

    await Tezos.contract.transfer({
      source: account,
      to: transaction.destination,
      amount: Number(transaction.amount),
      mutez: true,
    });
    const [[preapplied]] = preapply.mock.calls;
    const signature = preapplied[0].signature as NamedKeySignature;
    expect(signature.key_name).toBe('second');
    expect(signature.authenticator_hash).toBe(fixture.afterKeys.authenticatorHash);
    const injected = parseSignedOperation(inject.mock.calls[0][0]);
    expect(sameSignature(signature, injected.signature as NamedKeySignature)).toBe(true);
    expect(injected.contents[0]).toMatchObject({ kind: OpKind.TRANSACTION, source: account });
  });
});

describe('tza accounts and rescue keys through batches', () => {
  afterEach(() => vi.restoreAllMocks());

  function toolkit(signer: Signer, { initialized }: { initialized: boolean }) {
    const rpc = new RpcClient('http://unused.invalid');
    const Tezos = new TezosToolkit(rpc);
    Tezos.setSignerProvider(signer);
    Tezos.setForgerProvider(localForger);
    const context = (Tezos as unknown as { _context: Context })._context;
    vi.spyOn(rpc, 'getAuthenticatorHash').mockResolvedValue(
      initialized ? fixture.tzaAccount.authenticatorHash : null
    );
    vi.spyOn(rpc, 'getAuthenticatorKeys').mockResolvedValue(
      initialized ? fixture.tzaAccount.keyring : null
    );
    vi.spyOn(context.readProvider, 'getChainId').mockResolvedValue(fixture.chainId);
    vi.spyOn(context.readProvider, 'getBlockHash').mockResolvedValue(
      fixture.operations.initAccount.branch
    );
    vi.spyOn(context.readProvider, 'getNextProtocol').mockResolvedValue(Protocols.ProtoALpha);
    const getCounter = vi.spyOn(context.readProvider, 'getCounter').mockResolvedValue('5');
    vi.spyOn(context.readProvider, 'isAccountRevealed').mockResolvedValue(initialized);
    vi.spyOn(context.readProvider, 'getProtocolConstants').mockResolvedValue({
      hard_gas_limit_per_operation: new BigNumber(1040000),
      hard_gas_limit_per_block: new BigNumber(5200000),
      hard_storage_limit_per_operation: new BigNumber(60000),
      cost_per_byte: new BigNumber(250),
      stateful_account_required: false,
    } as never);
    vi.spyOn(rpc, 'getMempoolFilter').mockRejectedValue(new Error('no filter'));
    const applied = (contents: OperationContents[] = []) =>
      contents.map((content) => ({
        ...content,
        metadata: {
          operation_result: {
            status: 'applied',
            consumed_milligas: '1500000',
            ...(content.kind === OpKind.INIT_ACCOUNT || content.kind === OpKind.SET_RESCUE_KEY
              ? { storage_size: '61' }
              : {}),
          },
        },
      })) as OperationContentsAndResult[];
    vi.spyOn(rpc, 'simulateOperation').mockImplementation(async ({ operation }) => ({
      contents: applied(operation.contents),
    }));
    const preapply = vi
      .spyOn(rpc, 'preapplyOperations')
      .mockImplementation(async (operations) =>
        operations.map((operation) => ({ contents: applied(operation.contents) }))
      );
    const inject = vi
      .spyOn(rpc, 'injectOperation')
      .mockResolvedValue('oo6JPEAy8VuMRGaFuMmLNFFGdJgiaKfnmT1CpHJfKP3Ye5ZahiP');
    return { Tezos, preapply, inject, getCounter };
  }

  const [init, setRescueKey] = fixture.operations.initAccount.contents as unknown as [
    { authenticator_code_hash: string; initial_storage: unknown; salt: string },
    { public_key: string; proof: string },
  ];
  const tza = fixture.tzaAccount.address;
  const keys = [{ name: 'default', publicKey: fixture.keys.second.publicKey }];

  it('creates a tza account: Init_account then Set_rescue_key, without reveal', async () => {
    const signer = new StatefulAccountSigner(
      tza,
      new InMemorySigner(fixture.keys.second.secretKey)
    );
    const { Tezos, preapply, inject, getCounter } = toolkit(signer, { initialized: false });
    await Tezos.contract
      .batch()
      .withInitAccount({ source: tza, keys, salt: fixture.tzaAccount.salt })
      .withSetRescueKey({
        source: tza,
        publicKey: setRescueKey.public_key,
        proof: setRescueKey.proof,
      })
      .send();
    // The counter is that of the account, not of the key which signs.
    expect(getCounter).toHaveBeenCalledWith(tza, 'head');
    const [[[sent]]] = preapply.mock.calls;
    expect(sent.contents?.map((c) => c.kind)).toEqual([OpKind.INIT_ACCOUNT, OpKind.SET_RESCUE_KEY]);
    const { authenticator_code_hash, initial_storage, salt } = init;
    const { public_key, proof } = setRescueKey;
    expect(sent.contents?.[0]).toMatchObject({
      source: tza,
      authenticator_code_hash,
      initial_storage,
      salt,
      // No BLS key: the node needs the empty list.
      bls_proofs: [],
      counter: '6',
    });
    expect(sent.contents?.[1]).toMatchObject({ source: tza, public_key, proof, counter: '7' });
    // The storage of the keyring and of the rescue key is burned: the estimate covers it.
    expect(Number((sent.contents?.[0] as { storage_limit: string }).storage_limit)).toBeGreaterThan(
      0
    );
    // The account is not stateful yet: as octez-client, a plain signature by its default key.
    expect(typeof sent.signature).toBe('string');
    const injected = parseSignedOperation(inject.mock.calls[0][0]);
    const forged = await localForger.forge({
      branch: injected.branch,
      contents: injected.contents,
    });
    expect(
      verifySignature(
        forged,
        fixture.keys.second.publicKey,
        injected.signature as string,
        new Uint8Array([3])
      )
    ).toBe(true);
  });

  it('signs the operations of an initialized tza account with a named-key signature', async () => {
    const signer = new StatefulAccountSigner(
      tza,
      new InMemorySigner(fixture.keys.second.secretKey)
    );
    const { Tezos, inject } = toolkit(signer, { initialized: true });
    await Tezos.contract.transfer({ to: fixture.keys.bootstrap1.publicKeyHash, amount: 1 });
    const injected = parseSignedOperation(inject.mock.calls[0][0]);
    expect(injected.contents[0]).toMatchObject({ kind: OpKind.TRANSACTION, source: tza });
    expect(injected.signature).toMatchObject({
      key_name: 'default',
      authenticator_hash: fixture.tzaAccount.authenticatorHash,
    });
  });

  describe('a tza account whose keyring has a BLS key', () => {
    const [initBls] = fixture.operations.initAccountBls.contents as unknown as [
      { bls_proofs: string[] },
    ];
    const tza3 = fixture.tzaAccount3.address;
    const keys3 = [
      { name: 'default', publicKey: fixture.keys.second.publicKey },
      { name: 'bls', publicKey: fixture.keys.bls.publicKey },
    ];
    const blsSigner = () => new InMemorySigner(fixture.keys.bls.secretKey);
    const send = (signer: Signer, keys: NamedKey[]) => {
      const { Tezos, preapply } = toolkit(signer, { initialized: false });
      return {
        preapply,
        sent: Tezos.contract
          .batch()
          .withInitAccount({ source: tza3, keys, salt: fixture.tzaAccount3.salt })
          .withSetRescueKey({
            source: tza3,
            publicKey: setRescueKey.public_key,
            proof: setRescueKey.proof,
          })
          .send(),
      };
    };

    it('signs the proofs of possession of the BLS keys of a signer, as octez-client', async () => {
      const proved = await proveKeyringBlsKeys(keys3, blsSigner());
      expect(proved).toEqual([keys3[0], { ...keys3[1], blsProof: initBls.bls_proofs[0] }]);
      // A signer without the BLS key (here, another BLS key) proves nothing, and is not asked to.
      const other = new StatefulAccountSigner(
        tza3,
        new InMemorySigner(b58Encode(new Uint8Array(32).fill(1), PrefixV2.BLS12_381SecretKey))
      );
      const prove = vi.spyOn(other, 'provePossession');
      expect(await proveKeyringBlsKeys(keys3, other)).toEqual(keys3);
      expect(prove).not.toHaveBeenCalled();
    });

    it('sends the proofs in bls_proofs, given or signed by the signer of the batch', async () => {
      const given = send(
        new StatefulAccountSigner(tza3, new InMemorySigner(fixture.keys.second.secretKey)),
        await proveKeyringBlsKeys(keys3, blsSigner())
      );
      await given.sent;
      expect(given.preapply.mock.calls[0][0][0].contents?.[0]).toMatchObject({
        bls_proofs: initBls.bls_proofs,
      });
      const signed = send(new StatefulAccountSigner(tza3, blsSigner()), keys3);
      await signed.sent;
      expect(signed.preapply.mock.calls[0][0][0].contents?.[0]).toMatchObject({
        bls_proofs: initBls.bls_proofs,
      });
    });

    it('refuses a BLS key without proof which the signer does not hold', async () => {
      const { sent } = send(
        new StatefulAccountSigner(tza3, new InMemorySigner(fixture.keys.second.secretKey)),
        keys3
      );
      await expect(sent).rejects.toThrow(/proof of possession/);
    });
  });

  it('refuses an Init_account which is not first, or for another address', () => {
    const batch = new TezosToolkit('http://unused.invalid').contract.batch();
    batch.withSetRescueKey({ publicKey: setRescueKey.public_key, proof: setRescueKey.proof });
    expect(() => batch.withInitAccount({ source: tza, keys, salt: '00' })).toThrow(/first/);
    return expect(createInitAccountOperation({ source: tza, keys, salt: '00' })).rejects.toThrow(
      /Invalid address/
    );
  });

  it('refuses a key name on an account which is not stateful', async () => {
    const signer = new StatefulAccountSigner(
      fixture.keys.second.publicKeyHash,
      new InMemorySigner(fixture.keys.second.secretKey),
      { keyName: 'default' }
    );
    const { Tezos } = toolkit(signer, { initialized: false });
    await expect(
      Tezos.contract.transfer({ to: fixture.keys.bootstrap1.publicKeyHash, amount: 1 })
    ).rejects.toThrow(/only applies to stateful accounts/);
  });
});

describe('choosing the key of the keyring which signs', () => {
  afterEach(() => vi.restoreAllMocks());

  // The key of bootstrap1 is in its keyring under two names.
  const account = fixture.keys.bootstrap1.publicKeyHash;
  const keyring = [
    { name: 'laptop', public_key: fixture.keys.bootstrap1.publicKey },
    { name: 'default', public_key: fixture.keys.bootstrap1.publicKey },
    { name: 'second', public_key: fixture.keys.second.publicKey },
  ];
  const hash = fixture.afterKeys.authenticatorHash;

  function toolkit(signer: Signer) {
    const rpc = new RpcClient('http://unused.invalid');
    const Tezos = new TezosToolkit(rpc);
    Tezos.setSignerProvider(signer);
    Tezos.setForgerProvider(localForger);
    const context = (Tezos as unknown as { _context: Context })._context;
    vi.spyOn(rpc, 'getAuthenticatorHash').mockResolvedValue(hash);
    vi.spyOn(rpc, 'getAuthenticatorKeys').mockResolvedValue(keyring);
    vi.spyOn(context.readProvider, 'getChainId').mockResolvedValue(fixture.chainId);
    vi.spyOn(context.readProvider, 'getBlockHash').mockResolvedValue(
      fixture.operations.defaultKey.branch
    );
    vi.spyOn(context.readProvider, 'getNextProtocol').mockResolvedValue(Protocols.ProtoALpha);
    vi.spyOn(context.readProvider, 'getCounter').mockResolvedValue('3');
    vi.spyOn(context.readProvider, 'isAccountRevealed').mockResolvedValue(true);
    vi.spyOn(context.readProvider, 'getProtocolConstants').mockResolvedValue({
      hard_gas_limit_per_operation: new BigNumber(1040000),
      hard_gas_limit_per_block: new BigNumber(5200000),
      hard_storage_limit_per_operation: new BigNumber(60000),
      cost_per_byte: new BigNumber(250),
      stateful_account_required: false,
    } as never);
    vi.spyOn(rpc, 'getMempoolFilter').mockRejectedValue(new Error('no filter'));
    const applied = (contents: OperationContents[] = []) =>
      contents.map((content) => ({
        ...content,
        metadata: { operation_result: { status: 'applied', consumed_milligas: '2500000' } },
      })) as OperationContentsAndResult[];
    const simulate = vi
      .spyOn(rpc, 'simulateOperation')
      .mockImplementation(async ({ operation }) => ({ contents: applied(operation.contents) }));
    vi.spyOn(rpc, 'preapplyOperations').mockImplementation(async (operations) =>
      operations.map((operation) => ({ contents: applied(operation.contents) }))
    );
    const inject = vi
      .spyOn(rpc, 'injectOperation')
      .mockResolvedValue('oo6JPEAy8VuMRGaFuMmLNFFGdJgiaKfnmT1CpHJfKP3Ye5ZahiP');
    const injectedSignature = () => {
      const { signature, branch, contents } = parseSignedOperation(inject.mock.lastCall![0]);
      return { ...(signature as NamedKeySignature), branch, contents };
    };
    return { Tezos, simulate, injectedSignature };
  }

  const plain = () => new InMemorySigner(fixture.keys.bootstrap1.secretKey);
  const transfer = { to: fixture.keys.second.publicKeyHash, amount: 1 };

  it('signs with the default name of the key of the signer', async () => {
    const { Tezos, injectedSignature } = toolkit(plain());
    await Tezos.contract.transfer(transfer);
    expect(injectedSignature().key_name).toBe('default');
  });

  it('signs with the key name of a StatefulAccountSigner', async () => {
    const { Tezos, injectedSignature } = toolkit(
      new StatefulAccountSigner(account, plain(), { keyName: 'laptop' })
    );
    await Tezos.contract.transfer(transfer);
    expect(injectedSignature().key_name).toBe('laptop');
  });

  it('simulates and prices the key name of a StatefulAccountSigner', async () => {
    const { Tezos, simulate } = toolkit(
      new StatefulAccountSigner(account, plain(), { keyName: 'laptop' })
    );
    const estimate = await Tezos.estimate.transfer(transfer);
    const { branch, contents, signature } = simulate.mock.lastCall![0].operation;
    expect(signature).toMatchObject({ key_name: 'laptop' });
    const forged = await localForger.forge({ branch: branch!, contents: contents! });
    expect(estimate.opSize).toBe(forged.length / 2 + 64 + 4 + 'laptop'.length + 32);
  });

  it('lets the key name of a transfer override that of the signer, and prices it', async () => {
    const { Tezos, simulate, injectedSignature } = toolkit(
      new StatefulAccountSigner(account, plain(), { keyName: 'default' })
    );
    const estimate = await Tezos.estimate.transfer({ ...transfer, keyName: 'laptop' });
    const { branch, contents } = simulate.mock.lastCall![0].operation;
    const forged = await localForger.forge({ branch: branch!, contents: contents! });
    expect(estimate.opSize).toBe(forged.length / 2 + 64 + 4 + 'laptop'.length + 32);

    const op = await Tezos.contract.transfer({ ...transfer, keyName: 'laptop' });
    const signature = injectedSignature();
    expect(signature.key_name).toBe('laptop');
    // The key name is not an operation field.
    expect(op.raw.opOb.contents[0]).not.toHaveProperty('keyName');
    expect(signature.contents[0]).toMatchObject({ kind: OpKind.TRANSACTION, source: account });
    const suffix = forAuthSignedSuffix({
      chainId: fixture.chainId,
      authenticatorHash: hash,
      keyName: 'laptop',
    });
    const unsignedBytes = await localForger.forge({
      branch: signature.branch,
      contents: signature.contents,
    });
    expect(
      verifySignature(
        unsignedBytes + suffix,
        fixture.keys.bootstrap1.publicKey,
        signature.signature,
        new Uint8Array([3])
      )
    ).toBe(true);
  });

  it('passes the key name of a contract call to its transfer', () => {
    const method = new ContractMethodObject(
      {} as never,
      fixture.upgrader,
      { EncodeObject: () => ({ prim: 'Unit' }) } as never,
      'upgrade'
    );
    expect(method.toTransferParams({ keyName: 'laptop' })).toMatchObject({
      to: fixture.upgrader,
      keyName: 'laptop',
    });
  });

  it('signs a batch with the key name of its operations or of send, and refuses two names', async () => {
    const { Tezos, injectedSignature } = toolkit(plain());
    await Tezos.contract
      .batch()
      .withTransfer({ ...transfer, keyName: 'laptop' })
      .withTransfer(transfer)
      .send();
    expect(injectedSignature().key_name).toBe('laptop');

    await Tezos.contract.batch().withTransfer(transfer).send({ keyName: 'laptop' });
    expect(injectedSignature().key_name).toBe('laptop');

    await expect(
      Tezos.contract
        .batch()
        .withTransfer({ ...transfer, keyName: 'laptop' })
        .withTransfer({ ...transfer, keyName: 'default' })
        .send()
    ).rejects.toThrow(/single key/);
  });

  it('refuses a key name which is not the key of the signer', async () => {
    const { Tezos } = toolkit(plain());
    await expect(Tezos.contract.transfer({ ...transfer, keyName: 'second' })).rejects.toThrow(
      /not the key of the signer/
    );
  });
});
