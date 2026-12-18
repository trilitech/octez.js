/**
 * Signing the operations of stateful accounts (protocol Alpha onwards).
 *
 * The manager operations of a stateful account (an upgraded user account, or a tza account) are
 * signed by a named-key signature (`For_auth`): the name of a key of its keyring, the signature by
 * that key, and the authenticator hash of the account. The signed bytes are the generic operation
 * watermark (0x03), the forged operation, then the byte 0xfe, the chain, the hash and the key
 * name. As octez-client, octez.js signs every manager operation of a stateful account with a
 * named-key signature, the votes of a stateful delegate with a named-key signature unless its
 * default key is still the key of its address, and the operations of other accounts as before
 * (see {@link getOperationSigning}).
 */
import { HttpResponseError, STATUS_CODE } from '@tezos-x/octez.js-http-utils';
import { forAuthSignedSuffix, forgeSignedOperation } from '@tezos-x/octez.js-local-forging';
import {
  NamedKeySignature,
  OperationContents,
  OperationSignature,
  OpKind,
} from '@tezos-x/octez.js-rpc';
import { OctezJsError } from '@tezos-x/octez.js-core';
import {
  b58DecodeAndCheckPrefix,
  computeAuthenticatorHash,
  DEFAULT_KEY_NAME,
  encodeKey,
  getPkhfromPk,
  payloadLength,
  PrefixV2,
  publicKeyPrefixes,
  slhdsaParameterSetOfPublicKey,
  slhdsaPublicKeyPrefixes,
} from '@tezos-x/octez.js-utils';
import { Context } from '../context';
import { StatefulAccountSigner } from './stateful-account-signer';

/**
 *  @category Error
 *  Error that indicates that the key of the signer is not in the keyring of the stateful account
 *  whose operation it signs
 */
export class StatefulAccountSignerError extends OctezJsError {
  constructor(
    public readonly account: string,
    public readonly reason: string
  ) {
    super(`Cannot sign for the stateful account ${account}: ${reason}`);
    this.name = 'StatefulAccountSignerError';
  }
}

/** How the operations of a stateful account are signed. */
export interface NamedKeySigning {
  /**
   * The authenticator hash of the account, in hexadecimal; absent only in the batch whose
   * Init_account creates a tza account (no keyring exists yet).
   */
  authenticatorHash?: string;
  /** The name of the key of its keyring which signs. */
  keyName: string;
  /** The chain of the operation. */
  chainId: string;
}

const MANAGER_KINDS = new Set<string>([
  'reveal',
  'transaction',
  'origination',
  'delegation',
  'register_global_constant',
  'set_deposits_limit',
  'increase_paid_storage',
  'update_consensus_key',
  'update_companion_key',
  'transfer_ticket',
  'smart_rollup_originate',
  'smart_rollup_add_messages',
  'smart_rollup_cement',
  'smart_rollup_publish',
  'smart_rollup_refute',
  'smart_rollup_timeout',
  'smart_rollup_execute_outbox_message',
  'smart_rollup_recover_bond',
  'dal_publish_commitment',
  'init_account',
  'set_rescue_key',
]);

/** The source of a batch of manager operations, if `contents` is one. */
export function managerSource(contents: readonly { kind: string }[]): string | undefined {
  if (contents.length === 0 || !contents.every(({ kind }) => MANAGER_KINDS.has(kind))) {
    return undefined;
  }
  const source = (contents[0] as { source?: string }).source;
  return typeof source === 'string' ? source : undefined;
}

/** The source of a single voting operation (a ballot or proposals), if `contents` is one. */
export function votingSource(contents: readonly { kind: string }[]): string | undefined {
  if (contents.length !== 1 || !['ballot', 'proposals'].includes(contents[0].kind)) {
    return undefined;
  }
  const source = (contents[0] as { source?: string }).source;
  return typeof source === 'string' ? source : undefined;
}

/**
 * The authenticator hash of an account, or null if it is not a stateful account. Nodes of
 * protocols without stateful accounts do not have the RPC: their accounts are not stateful.
 */
export async function getAuthenticatorHash(
  context: Context,
  account: string
): Promise<string | null> {
  if (typeof context.rpc.getAuthenticatorHash !== 'function') {
    return null;
  }
  // A tza account is always asked; the other accounts only on protocols with stateful accounts,
  // so that octez.js makes no more requests than before on the other protocols.
  if (!account.startsWith(PrefixV2.TzaAccountHash) && !(await hasStatefulAccounts(context))) {
    return null;
  }
  try {
    return (await context.rpc.getAuthenticatorHash(account)) ?? null;
  } catch (err: unknown) {
    if (err instanceof HttpResponseError && err.status === STATUS_CODE.NOT_FOUND) {
      return null;
    }
    throw err;
  }
}

// Whether a context's network has stateful accounts, as last found, and when (see
// hasStatefulAccounts). Kept for a while so that octez.js asks at most once in that time.
const statefulAccountsKnown = new WeakMap<Context, { value: boolean; at: number }>();
const STATEFUL_ACCOUNTS_TTL_MS = 10 * 60 * 1000;

/**
 * Whether the protocol of the head has stateful accounts. Protocol Alpha says so in its constants
 * (`stateful_account_required`); protocol Vienna has no such constant, but its nodes answer the
 * address of the upgrader (`/context/upgrader/contract_hash`), which nodes of protocols without
 * stateful accounts do not have (404). The answer is kept for ten minutes per context.
 */
export async function hasStatefulAccounts(context: Context): Promise<boolean> {
  const known = statefulAccountsKnown.get(context);
  if (known !== undefined && Date.now() - known.at < STATEFUL_ACCOUNTS_TTL_MS) {
    return known.value;
  }
  const value = await findStatefulAccounts(context);
  statefulAccountsKnown.set(context, { value, at: Date.now() });
  return value;
}

async function findStatefulAccounts(context: Context): Promise<boolean> {
  try {
    const constants = await context.readProvider.getProtocolConstants('head');
    if (
      typeof constants === 'object' &&
      constants !== null &&
      'stateful_account_required' in constants
    ) {
      return true;
    }
  } catch {
    // Asked below.
  }
  if (typeof context.rpc.getUpgraderContractHash !== 'function') {
    return false;
  }
  try {
    return typeof (await context.rpc.getUpgraderContractHash()) === 'string';
  } catch {
    return false;
  }
}

/** The keyring of a stateful account. */
export async function getAuthenticatorKeys(
  context: Context,
  account: string
): Promise<{ name: string; public_key: string }[]> {
  if (typeof context.rpc.getAuthenticatorKeys !== 'function') {
    return [];
  }
  return (await context.rpc.getAuthenticatorKeys(account)) ?? [];
}

// The key of `keyring` which signs: the key named `keyName` if given (as `--key-name` of
// octez-client), which must be `signerKey`, or else the key of the keyring which is `signerKey`
// (`default` first). Without a signer key (a simulation), the key named `default`.
function signingKeyName(
  account: string,
  keyring: readonly KeyringEntry[],
  signerKey: string | undefined,
  keyName: string | undefined
): KeyringEntry {
  if (keyName !== undefined) {
    const entry = keyring.find(({ name }) => name === keyName);
    if (entry === undefined) {
      throw new StatefulAccountSignerError(account, `its keyring has no key named "${keyName}"`);
    }
    if (signerKey !== undefined && entry.public_key !== signerKey) {
      throw new StatefulAccountSignerError(
        account,
        `the key named "${keyName}" of its keyring is not the key of the signer`
      );
    }
    return entry;
  }
  const candidates =
    signerKey === undefined
      ? keyring.filter(({ name }) => name === DEFAULT_KEY_NAME)
      : keyring.filter(({ public_key }) => public_key === signerKey);
  const entry = candidates.find(({ name }) => name === DEFAULT_KEY_NAME) ?? candidates[0];
  if (entry === undefined) {
    throw new StatefulAccountSignerError(
      account,
      signerKey === undefined
        ? `its keyring has no key named "${DEFAULT_KEY_NAME}"`
        : `the key of the signer (${signerKey}) is not in its keyring`
    );
  }
  return entry;
}

/** A key of a keyring. */
interface KeyringEntry {
  name: string;
  public_key: string;
}

/** How an operation is signed, and by which key (in Base58Check) when it is known. */
export type OperationSigning =
  | {
      form: 'plain';
      publicKey?: string;
      /**
       * For the batch which creates a tza account, the key name of its simulation: octez-client
       * simulates it with a named-key signature even when the `default` key signs it plainly.
       */
      simulationKeyName?: string;
    }
  | ({ form: 'named'; publicKey: string } & NamedKeySigning);

// The keyring committed by an Init_account: its initial storage, a list of pairs of a name and a
// key (in binary, or in Base58Check).
function initAccountKeyring(content: { initial_storage?: unknown }): KeyringEntry[] {
  const storage = content.initial_storage;
  if (!Array.isArray(storage)) {
    return [];
  }
  return storage.flatMap(
    (item: { prim?: string; args?: { string?: string; bytes?: string }[] }) => {
      const [name, key] = item?.prim === 'Pair' && Array.isArray(item.args) ? item.args : [];
      if (typeof name?.string !== 'string') {
        return [];
      }
      const public_key =
        typeof key?.bytes === 'string'
          ? encodeKey(key.bytes)
          : typeof key?.string === 'string'
            ? key.string
            : undefined;
      return public_key === undefined ? [] : [{ name: name.string, public_key }];
    }
  );
}

/**
 * How `contents` are signed, as octez-client signs them (protocol Vienna):
 * - the manager operations of a stateful account: a named-key signature carrying its
 *   authenticator hash, by the key of its keyring named `keyName`, or else by the key of the
 *   signer (`default` first);
 * - the batch whose Init_account creates a tza account: it is signed by a key of the keyring which
 *   it installs: a plain signature by its `default` key, or a named-key signature by another key
 *   (or by the key named `keyName`), carrying the hash of that keyring;
 * - a ballot or proposals of a stateful delegate: a plain signature while its `default` key is
 *   the key of its address and no key name is given (so that a delegate signing with a wallet
 *   which does not know stateful accounts keeps voting), a named-key signature otherwise;
 * - other operations, and the operations of other accounts: a plain signature, as before.
 * @param signerKey the key which signs (or a function which gives it, called only for the
 * operations of a stateful account, a tza account or a delegate); if undefined, the key named
 * `keyName`, or else `default`
 * @throws {@link StatefulAccountSignerError} if the signer cannot sign for the account
 */
export async function getOperationSigning(
  context: Context,
  contents: readonly OperationContents[],
  keyName: string | undefined,
  signerKey: string | undefined | (() => Promise<string | undefined>)
): Promise<OperationSigning> {
  const managerAccount = managerSource(contents);
  const account = managerAccount ?? votingSource(contents);
  if (account === undefined) {
    if (keyName !== undefined) {
      throw new OctezJsError(
        'A key name only applies to the manager and voting operations of stateful accounts'
      );
    }
    return { form: 'plain' };
  }
  const authenticatorHash = await getAuthenticatorHash(context, account);
  const initAccount =
    managerAccount !== undefined && contents[0].kind === OpKind.INIT_ACCOUNT
      ? (contents[0] as { initial_storage?: unknown })
      : undefined;
  const resolveKey = async () => (typeof signerKey === 'function' ? signerKey() : signerKey);
  if (authenticatorHash === null) {
    if (initAccount === undefined) {
      if (keyName !== undefined) {
        throw new StatefulAccountSignerError(
          account,
          'a key name only applies to stateful accounts, and this account is not one'
        );
      }
      return { form: 'plain' };
    }
    const keyring = initAccountKeyring(initAccount);
    const entry = signingKeyName(account, keyring, await resolveKey(), keyName);
    const chainId = await context.readProvider.getChainId();
    // Vienna: a named-key signature always carries a hash; for the batch creating the account,
    // that of the keyring its Init_account commits to.
    return keyName === undefined && entry.name === DEFAULT_KEY_NAME
      ? { form: 'plain', publicKey: entry.public_key, simulationKeyName: DEFAULT_KEY_NAME }
      : {
          form: 'named',
          authenticatorHash: computeAuthenticatorHash(
            keyring.map(({ name, public_key }) => ({ name, publicKey: public_key }))
          ),
          keyName: entry.name,
          chainId,
          publicKey: entry.public_key,
        };
  }
  const key = await resolveKey();
  const [keyring, chainId] = await Promise.all([
    getAuthenticatorKeys(context, account),
    context.readProvider.getChainId(),
  ]);
  if (managerAccount === undefined && keyName === undefined) {
    const defaultKey = keyring.find(({ name }) => name === DEFAULT_KEY_NAME);
    if (
      defaultKey !== undefined &&
      !account.startsWith(PrefixV2.TzaAccountHash) &&
      getPkhfromPk(defaultKey.public_key) === account &&
      (key === undefined || key === defaultKey.public_key)
    ) {
      return { form: 'plain', publicKey: defaultKey.public_key };
    }
  }
  const entry = signingKeyName(account, keyring, key, keyName);
  return {
    form: 'named',
    authenticatorHash,
    keyName: entry.name,
    chainId,
    publicKey: entry.public_key,
  };
}

/**
 * How the signer of the context signs the manager operations of `account`: undefined if the
 * account is not a stateful account (a plain signature, as before stateful accounts), otherwise
 * the named key of its keyring which signs. That is the key named `keyName` if given (as
 * `--key-name` of octez-client), or else the key of the keyring which is the key of the signer,
 * `default` first.
 * @throws {@link StatefulAccountSignerError} if the key of the signer is not that key
 */
export async function getNamedKeySigning(
  context: Context,
  account: string,
  keyName?: string
): Promise<NamedKeySigning | undefined> {
  const signing = await getOperationSigning(
    context,
    [{ kind: OpKind.TRANSACTION, source: account } as OperationContents],
    keyName,
    () => context.signer.publicKey()
  );
  if (signing.form === 'plain') {
    return undefined;
  }
  const { authenticatorHash, keyName: name, chainId } = signing;
  return { authenticatorHash, keyName: name, chainId };
}

/**
 * The key name which signs: `keyName` if given, or else the key name of the signer of the context
 * if it is a {@link StatefulAccountSigner} with one.
 */
export function effectiveKeyName(context: Context, keyName?: string): string | undefined {
  return (
    keyName ??
    (context.signer instanceof StatefulAccountSigner ? context.signer.keyName : undefined)
  );
}

/**
 * Signs a forged operation with the signer of the context: a named-key signature for the
 * operations of a stateful account, a plain signature otherwise (see
 * {@link getOperationSigning}).
 * @returns the signed operation (hexadecimal) and its signature
 */
export async function signOperation(
  context: Context,
  forged: string,
  contents: readonly OperationContents[],
  keyName?: string
): Promise<{ sbytes: string; signature: OperationSignature }> {
  const name = effectiveKeyName(context, keyName);
  const signing = await getOperationSigning(context, contents, name, () =>
    context.signer.publicKey()
  );
  if (signing.form === 'plain') {
    const signed = await context.signer.sign(forged, new Uint8Array([3]));
    return { sbytes: signed.sbytes, signature: signed.prefixSig };
  }
  const suffix = forAuthSignedSuffix(signing);
  const signed = await context.signer.sign(forged + suffix, new Uint8Array([3]));
  const signature: NamedKeySignature = {
    ...(signing.authenticatorHash === undefined
      ? {}
      : { authenticator_hash: signing.authenticatorHash }),
    key_name: signing.keyName,
    signature: signed.prefixSig,
  };
  return {
    sbytes: forgeSignedOperation(forged, signature, contents as OperationContents[]),
    signature,
  };
}

/**
 * The signature which a simulation of `contents` carries, as octez-client fills it: for the
 * operations of a stateful account (or the batch whose Init_account creates a tza account), a
 * named-key signature carrying its authenticator hash and the name of the key which will sign,
 * with a dummy signature: the protocol checks the hash and the key name as on any validation,
 * and charges the check of a signature by that key. Otherwise `stub`, as before stateful
 * accounts.
 */
export function simulationSignature(signing: OperationSigning, stub: string): OperationSignature {
  if (signing.form === 'plain') {
    return signing.simulationKeyName === undefined
      ? stub
      : { key_name: signing.simulationKeyName, signature: stub };
  }
  return {
    ...(signing.authenticatorHash === undefined
      ? {}
      : { authenticator_hash: signing.authenticatorHash }),
    key_name: signing.keyName,
    signature: stub,
  };
}

const longSignatureSizes: Partial<Record<PrefixV2, number>> = {
  [PrefixV2.BLS12_381PublicKey]: payloadLength[PrefixV2.BLS12_381Signature],
  [PrefixV2.MLDSA44PublicKey]: payloadLength[PrefixV2.MLDSA44Signature],
  [PrefixV2.FAESTPublicKey]: payloadLength[PrefixV2.FAESTSignature],
};

// The size of the signatures of a key, if they are longer than 64 bytes.
function longSignatureSize(publicKey: string): number | undefined {
  const [key, pre] = b58DecodeAndCheckPrefix(publicKey, publicKeyPrefixes);
  if (slhdsaPublicKeyPrefixes.includes(pre)) {
    return slhdsaParameterSetOfPublicKey(key)?.signatureSize;
  }
  return longSignatureSizes[pre];
}

/**
 * The size of the signature of an operation once forged, as octez-client computes it: the
 * signature (with a 2-byte prefix tag for signatures longer than 64 bytes), or for a named-key
 * signature, its element: 0xfe, the case byte, the authenticator hash, the key name and its
 * length byte, the presence byte of the signature prefix (with its tag), and the signature.
 * @param publicKey the key which signs
 */
export function operationSignatureSize(
  publicKey: string,
  signing?: Pick<NamedKeySigning, 'keyName'> & { authenticatorHash?: string }
): number {
  const long = longSignatureSize(publicKey);
  if (signing === undefined) {
    return long === undefined ? 64 : long + 2;
  }
  const signatureSize = long === undefined ? 64 : long + 1;
  // Vienna's element: 0xfe, the case byte, the 32-byte hash, the name and its length byte, the
  // presence byte of the signature prefix, then the signature (with its tag if long).
  return signatureSize + 4 + new TextEncoder().encode(signing.keyName).length + 32;
}
