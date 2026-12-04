/**
 * Signing the manager operations of stateful accounts (protocol Alpha onwards).
 *
 * The manager operations of a stateful account (an upgraded user account, or a tzx account) are
 * signed by a named-key signature (`For_auth`): the name of a key of its keyring, the signature by
 * that key, and the authenticator hash of the account. The signed bytes are the watermark of
 * manager operations (0x03), the forged operation, then the byte 0xfe, the chain, the hash and
 * the key name. As octez-client, octez.js signs every manager operation of a stateful account
 * with a named-key signature, and the operations of other accounts as before.
 */
import { HttpResponseError, STATUS_CODE } from '@tezos-x/octez.js-http-utils';
import { forAuthSignedSuffix, forgeSignedOperation } from '@tezos-x/octez.js-local-forging';
import { NamedKeySignature, OperationContents, OperationSignature } from '@tezos-x/octez.js-rpc';
import { OctezJsError } from '@tezos-x/octez.js-core';
import {
  b58DecodeAndCheckPrefix,
  DEFAULT_KEY_NAME,
  payloadLength,
  PrefixV2,
  publicKeyPrefixes,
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
  /** The authenticator hash of the account, in hexadecimal. */
  authenticatorHash: string;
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
  // A tzx account is always asked; the other accounts only on protocols with stateful accounts,
  // so that octez.js makes no more requests than before on the other protocols.
  if (!account.startsWith(PrefixV2.TzxAccountHash) && !(await hasStatefulAccounts(context))) {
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

/**
 * Whether the protocol of the head has stateful accounts (protocol Alpha onwards): its constants
 * have the flags of stateful accounts.
 */
export async function hasStatefulAccounts(context: Context): Promise<boolean> {
  try {
    const constants = await context.readProvider.getProtocolConstants('head');
    return (
      typeof constants === 'object' &&
      constants !== null &&
      'stateful_account_required' in constants
    );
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
  const authenticatorHash = await getAuthenticatorHash(context, account);
  if (authenticatorHash === null) {
    if (keyName !== undefined) {
      throw new StatefulAccountSignerError(
        account,
        'a key name only applies to stateful accounts, and this account is not one'
      );
    }
    return undefined;
  }
  const [keyring, signerKey, chainId] = await Promise.all([
    getAuthenticatorKeys(context, account),
    context.signer.publicKey(),
    context.readProvider.getChainId(),
  ]);
  const keys = keyring;
  const candidates = keys.filter(({ public_key }) => public_key === signerKey);
  let name: string;
  if (keyName !== undefined) {
    const entry = keys.find(({ name }) => name === keyName);
    if (entry === undefined) {
      throw new StatefulAccountSignerError(account, `its keyring has no key named "${keyName}"`);
    }
    if (entry.public_key !== signerKey) {
      throw new StatefulAccountSignerError(
        account,
        `the key named "${keyName}" of its keyring is not the key of the signer`
      );
    }
    name = keyName;
  } else if (candidates.length === 0) {
    throw new StatefulAccountSignerError(
      account,
      `the key of the signer (${signerKey}) is not in its keyring`
    );
  } else {
    name = (candidates.find(({ name }) => name === DEFAULT_KEY_NAME) ?? candidates[0]).name;
  }
  return { authenticatorHash, keyName: name, chainId };
}

/**
 * Signs a forged operation with the signer of the context: a named-key signature if its source is
 * a stateful account, a plain signature otherwise.
 * @returns the signed operation (hexadecimal) and its signature
 */
export async function signOperation(
  context: Context,
  forged: string,
  contents: readonly OperationContents[],
  keyName?: string
): Promise<{ sbytes: string; signature: OperationSignature }> {
  const source = managerSource(contents);
  const name =
    keyName ??
    (context.signer instanceof StatefulAccountSigner ? context.signer.keyName : undefined);
  const signing =
    source === undefined ? undefined : await getNamedKeySigning(context, source, name);
  if (signing === undefined) {
    const signed = await context.signer.sign(forged, new Uint8Array([3]));
    return { sbytes: signed.sbytes, signature: signed.prefixSig };
  }
  const suffix = forAuthSignedSuffix(signing);
  const signed = await context.signer.sign(forged + suffix, new Uint8Array([3]));
  const signature: NamedKeySignature = {
    authenticator_hash: signing.authenticatorHash,
    key_name: signing.keyName,
    signature: signed.prefixSig,
  };
  return {
    sbytes: forgeSignedOperation(forged, signature, contents as OperationContents[]),
    signature,
  };
}

const longSignatureSizes: Partial<Record<PrefixV2, number>> = {
  [PrefixV2.BLS12_381PublicKey]: payloadLength[PrefixV2.BLS12_381Signature],
  [PrefixV2.MLDSA44PublicKey]: payloadLength[PrefixV2.MLDSA44Signature],
  [PrefixV2.FAESTPublicKey]: payloadLength[PrefixV2.FAESTSignature],
};

/**
 * The size of the signature of an operation once forged, as octez-client computes it: the
 * signature (with a 2-byte prefix tag for signatures longer than 64 bytes), or for a named-key
 * signature, its element: 0xfe, the authenticator hash and its option byte, the key name and its
 * length byte, the option byte of the signature prefix (with its scheme tag), and the signature.
 * @param publicKey the key which signs
 */
export function operationSignatureSize(
  publicKey: string,
  signing?: Pick<NamedKeySigning, 'keyName'> & { authenticatorHash?: string }
): number {
  const [, pre] = b58DecodeAndCheckPrefix(publicKey, publicKeyPrefixes);
  const long = longSignatureSizes[pre];
  if (signing === undefined) {
    return long === undefined ? 64 : long + 2;
  }
  const signatureSize = long === undefined ? 64 : long + 1;
  const hashSize = signing.authenticatorHash === undefined ? 0 : 20;
  return signatureSize + 4 + new TextEncoder().encode(signing.keyName).length + hashSize;
}
