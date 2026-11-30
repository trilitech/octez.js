/**
 * Address of the NAC (Native Atomic Composability) precompile on the Tezos X EVM runtime.
 * EVM → Michelson calls are sent to this address.
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_PRECOMPILE_ADDRESS = '0xff00000000000000000000000000000000000007' as const;

/**
 * Address of the NAC gateway contract on the Tezos X Michelson runtime, the same on
 * previewnet and mainnet. Michelson → EVM calls are sent to this contract. Pass
 * `gatewayAddress` to {@link buildMichelsonToEvmCall} to use another gateway.
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_GATEWAY = 'KT18oDJJKXMKhfE1bSuAPGp92pYcwVDiqsPw';

/**
 * HTTP method enum used by the generic NAC `call` entrypoint (`uint8` on the EVM
 * runtime, `nat` on the Michelson runtime).
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_HTTP_POST = 1;

/**
 * Fixed wei ↔ mutez exchange between the two runtimes: 1 mutez (10⁻⁶ XTZ) is
 * 10¹² wei (XTZ has 18 decimals on the EVM runtime).
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const WEI_PER_MUTEZ = BigInt(1_000_000_000_000);

/**
 * URL prefix targeting an account of the Michelson runtime (EVM → Michelson).
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_TEZOS_RUNTIME_URL = 'http://tezos/';

/**
 * URL prefix targeting an account of the EVM runtime (Michelson → EVM).
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_ETHEREUM_RUNTIME_URL = 'http://ethereum/';

/**
 * Default EVM gas limits for calls to the NAC precompile. They are rough defaults, with
 * headroom over the gas used on previewnet by simple calls: about 2.6M for a transfer to an
 * implicit account and 2.4M for a call to a contract entrypoint that does nothing. A call to
 * a contract that does more work can need more: estimate the gas (`eth_estimateGas`) and
 * replace `gasLimit` before signing when in doubt.
 *
 * @deprecated Use the export of the same name in `@tezos-x/octez.js-tezosx` instead. That
 * package is not a drop-in replacement: its error classes are distinct, its types differ and
 * its validation is stricter. The Tezos X helpers of `@tezos-x/octez.js-utils` will be removed
 * in a future major release.
 */
export const NAC_RECOMMENDED_GAS = {
  call: BigInt(3_000_000),
  callMichelson: BigInt(5_000_000),
} as const;
