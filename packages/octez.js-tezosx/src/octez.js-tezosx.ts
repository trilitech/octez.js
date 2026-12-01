/**
 * @packageDocumentation
 * @module @tezos-x/octez.js-tezosx
 */

/** Beta. The public API is subject to change. */
export { VERSION } from './version';
export * from './amount';
export * from './constants';
export * from './errors';
export * from './types';
export * from './materialization';
export { DEFAULT_KNOWN_SIGNATURES } from './method-signature';
export * from './michelson-to-evm';
export * from './evm-to-michelson';
export { getEthereumAlias, getTezosAlias, type AliasKernel } from './aliases';
