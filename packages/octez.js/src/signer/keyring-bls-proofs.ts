import { Signer } from '@tezos-x/octez.js-core';
import { isBlsPublicKey, NamedKey } from '@tezos-x/octez.js-utils';

/**
 * Gives each BLS key of `keys` its proof of possession, as a BLS key enters a keyring
 * (`Init_account`, `%set_keys`, `%add_key`): a key which has a `blsProof` keeps it, and a BLS
 * key of `signer` gets the proof the signer signs (the same proof as for the reveal of a tz4
 * account). Other keys are unchanged. A BLS key of another signer needs its `blsProof` given: the
 * keyring then refuses it without proof (see `keyringBlsProofs`, `setKeysParameter`).
 *
 * @example
 * ```
 * const keys = await proveKeyringBlsKeys([{ name: 'bls', publicKey: 'BLpk...' }], blsSigner);
 * await Tezos.contract.transfer({ to: account, amount: 0, parameter: addKeyParameter(keys[0]) });
 * ```
 */
export async function proveKeyringBlsKeys(keys: NamedKey[], signer?: Signer): Promise<NamedKey[]> {
  let signerKey: Promise<string> | undefined;
  let signerProof: Promise<string> | undefined;
  // The proof of `publicKey` if it is the key of the signer: the signer is only asked for its
  // proof (once) when it holds a BLS key of the keyring.
  const proofOf = async (publicKey: string): Promise<string | undefined> => {
    if (signer?.provePossession === undefined) {
      return undefined;
    }
    signerKey ??= signer.publicKey();
    if ((await signerKey) !== publicKey) {
      return undefined;
    }
    signerProof ??= signer.provePossession().then(({ prefixSig }) => prefixSig);
    return signerProof;
  };
  const proved: NamedKey[] = [];
  for (const key of keys) {
    if (key.blsProof !== undefined || !isBlsPublicKey(key.publicKey)) {
      proved.push(key);
      continue;
    }
    const blsProof = await proofOf(key.publicKey);
    proved.push(blsProof === undefined ? key : { ...key, blsProof });
  }
  return proved;
}
