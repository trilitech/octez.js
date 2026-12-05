import { RawSignResult, Signer, SignResult } from '@tezos-x/octez.js-core';
import {
  InvalidAddressError,
  validateAccountHash,
  validateKeyName,
  ValidationResult,
} from '@tezos-x/octez.js-utils';

/**
 * The signer of a stateful account (protocol Alpha onwards) whose address is not the hash of the
 * key which signs: a tza account, or an upgraded account whose keys were rotated. Its public key
 * hash is the address of the account, so that octez.js prepares the operations of the account
 * (source, counter), while the key of `signer`, a key of the keyring of the account, signs them,
 * with a named-key signature.
 *
 * An upgraded account whose key is still its default key does not need it: the signer of its key
 * signs its operations with named-key signatures already.
 *
 * @example
 * ```
 * Tezos.setSignerProvider(
 *   new StatefulAccountSigner('tza1...', new InMemorySigner('edsk...'), { keyName: 'laptop' })
 * );
 * ```
 */
export class StatefulAccountSigner implements Signer {
  /** The name of the key of the keyring which signs, if given. */
  public readonly keyName?: string;

  /**
   * @param account the address of the stateful account (tz1 to tz4, or tza)
   * @param signer the signer of a key of its keyring
   * @param options.keyName the name of that key in the keyring; by default, the name of the key
   * of the signer in the keyring (`default` first)
   */
  constructor(
    public readonly account: string,
    private readonly signer: Signer,
    options: { keyName?: string } = {}
  ) {
    const validation = validateAccountHash(account);
    if (validation !== ValidationResult.VALID) {
      throw new InvalidAddressError(account, validation);
    }
    if (options.keyName !== undefined) {
      validateKeyName(options.keyName);
    }
    this.keyName = options.keyName;
  }

  sign(op: string, magicByte?: Uint8Array): Promise<SignResult> {
    return this.signer.sign(op, magicByte);
  }

  publicKey(): Promise<string> {
    return this.signer.publicKey();
  }

  async publicKeyHash(): Promise<string> {
    return this.account;
  }

  secretKey(): Promise<string | undefined> {
    return this.signer.secretKey();
  }

  provePossession(): Promise<RawSignResult> {
    if (this.signer.provePossession === undefined) {
      throw new Error('The signer of this stateful account cannot prove possession of its key');
    }
    return this.signer.provePossession();
  }
}
