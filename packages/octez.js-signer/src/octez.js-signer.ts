/**
 * @packageDocumentation
 * @module @tezos-x/octez.js-signer
 */
export * from './in-memory-signer';
export { VERSION } from './version';
export * from './derivation-tools';
export * from './helpers';
export { InvalidPassphraseError, InvalidMnemonicError } from './errors';
export { PublicKey } from './key-interface';
export { BLS48Key, BLS48PublicKey } from './bls48-key';
export { SLHDSAKey, SLHDSAPublicKey } from './slhdsa-key';

export { mnemonicToEntropy } from './mnemonic';
export { entropyToMnemonic } from './mnemonic';
export { generateMnemonic } from './mnemonic';
export { deriveKeyFromMnemonic, type DerivedKey } from './mnemonic';
