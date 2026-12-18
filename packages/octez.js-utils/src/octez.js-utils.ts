/**
 * @packageDocumentation
 * @module @tezos-x/octez.js-utils
 */

// Re-export everything from encoding
export * from './encoding';
// Re-export everything from validators
export * from './validators';
// Re-export cross-runtime alias computation
export * from './alias';
// Re-export version
export { VERSION } from './version';
// Re-export SLH-DSA parameter sets
export * from './slhdsa';

export * from './bls48-581';
// Re-export constants
export { PrefixV2, payloadLength } from './constants';
// Re-export from verify-signature
export { verifySignature, BLS12_381_DST, POP_DST } from './verify-signature';
// Re-export errors
export * from './errors';
// Re-export cross-runtime operation hash computation
export * from './operation-hash';
// Re-export format
export { format } from './format';
// Re-export Tezos X cross-runtime helpers
export * from './tezosx';
// Re-export stateful accounts: keyrings, tza addresses, upgrades and rescue keys
export * from './stateful-account';

/** Descriptive alias of getPkhfromPk. Keeps the same supported keys and errors. */
export { getPkhfromPk as getPublicKeyHashFromPublicKey } from './encoding';
