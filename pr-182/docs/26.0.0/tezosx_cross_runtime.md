# Cross-runtime calls

> **Warning**
>
> This feature is a work in progress and might go through refinements in the near future.

Tezos X runs two runtimes side by side: the Michelson runtime and the EVM runtime. With [NAC (Native Atomic Composability)](https://docs.etherlink.com/overview/native-atomic-composability), a contract of one runtime can call the other within a single atomic transaction:

- on the Michelson runtime, through the **NAC gateway** contract (`%call` and `%call_evm` entrypoints);
- on the EVM runtime, through the **NAC precompile** at `0xff00000000000000000000000000000000000007` (`call` and `callMichelson` methods).

The optional `@tezos-x/octez.js-tezosx` package provides helpers that wrap an operation of one runtime into the NAC call to sign and send on the other runtime. They only prepare unsigned calls: they never sign or send anything. The package is in beta, and its API may still change. It is not pulled in by `@tezos-x/octez.js-utils` or by the toolkit, so applications that do not use Tezos X do not depend on it.

The package is not on npm yet: it will be published with an octez.js release. Until then, build
it from the repository: clone [octez.js](https://github.com/trilitech/octez.js), then run `npm ci`
and `npm run build` at its root. Once it is published, install it with:

```
npm i --save @tezos-x/octez.js-tezosx
```

Older copies of these helpers are still exported by `@tezos-x/octez.js-utils`, but they are deprecated there and will be removed in a future major release: import them from `@tezos-x/octez.js-tezosx`. The deprecated copies do not make the checks described in [Offline validation and its limits](#offline-validation-and-its-limits). The helpers that compute the hashes of cross-runtime operations, `getEthereumTransactionHash` and `getTezosOperationHash`, are not deprecated: they stay in `@tezos-x/octez.js-utils` (see [Operation hashes](#operation-hashes)). The [API reference](https://octez-js.tezos.com/typedoc/modules/_tezos-x_octez.js-tezosx.html) lists every function and type of the package.

The examples below use previewnet: see [Support for Tezos X](https://trilitech.github.io/octez.js/pr-182/docs/26.0.0/tezosx_support.md#networks) for the endpoints of the other networks.

## Michelson → EVM

`buildMichelsonToEvmCall` turns an EVM transaction (`to`, `value` in wei, `data`) into a call to the NAC gateway. `toTransferParams` turns that call into parameters for `Tezos.contract.transfer` or `Tezos.wallet.transfer`.

```js
import { TezosToolkit } from '@tezos-x/octez.js';
import { buildMichelsonToEvmCall, toTransferParams } from '@tezos-x/octez.js-tezosx';

const Tezos = new TezosToolkit('https://michelson.previewnet.tezosx.nomadic-labs.com');
// Tezos.setSignerProvider(...)

// Send 1 tez (10^18 wei) to an EVM account
const call = buildMichelsonToEvmCall({
  to: '0xdeAD000000000000000042000000000000000000',
  value: 10n ** 18n,
});
const op = await Tezos.contract.transfer(toTransferParams(call));
await op.confirmation();
```

- `to` must be a valid EVM address; a mixed-case address must carry a valid EIP-55 checksum.
- A transaction without calldata is a native transfer, sent through the `%call` entrypoint.
- A transaction with calldata is an EVM contract call, sent through the `%call_evm` entrypoint. The gateway needs the ABI signature of the called method: pass it as `methodSignature` (it is sent in its canonical form, e.g. `transfer(address,uint256)`, which must match the calldata selector), or let the package look the selector up in `DEFAULT_KNOWN_SIGNATURES` or in your own `knownSignatures`. A `methodSignature` without calldata is rejected.
- Amounts are given as a `bigint`, a safe integer `number` or a decimal / `0x` hex string. The value must be a whole number of mutez (a multiple of 10¹² wei): a `SubMutezPrecisionError` is thrown otherwise, so that no amount is silently lost.
- The NAC gateway address defaults to `NAC_GATEWAY`; pass the `gatewayAddress` option to use another gateway.

```js
const call = buildMichelsonToEvmCall({
  to: '0x…', // ERC-20 contract
  data: '0xa9059cbb…',
  methodSignature: 'transfer(address,uint256)',
});
```

## EVM → Michelson

`buildEvmToMichelsonCall` turns an operation of the Michelson runtime into an unsigned EVM transaction to the NAC precompile (`to`, `data`, `value` in wei, `gasLimit`). Sign and send it with your EVM library.

```js
import { buildEvmToMichelsonCall } from '@tezos-x/octez.js-tezosx';

// Send 1000 mutez to a Michelson account
const transfer = buildEvmToMichelsonCall({
  kind: 'transfer',
  destination: 'tz1VSUr8wwNhLAzempoch5d6hLRiTh8Cjcjb',
  amount: 1000n,
});

// Call a Michelson contract
const call = buildEvmToMichelsonCall({
  kind: 'call-michelson',
  destination: 'KT1PWx2mnDueood7fEmfbBDKx1D9BAnnXitn',
  entrypoint: 'set',
  parameter: { value: { prim: 'Pair', args: [{ int: '1' }, { string: 'a' }] } },
});

// e.g. with viem
await walletClient.sendTransaction({
  to: call.to,
  data: call.data,
  value: call.value,
  gas: call.gasLimit,
});
```

`gasLimit` is a default (`NAC_RECOMMENDED_GAS`): 3M for a transfer, 5M for a contract call, with headroom over the gas used by simple calls on previewnet. A call to a contract that does more work can need more: estimate the gas, for example with `eth_estimateGas`, and use the estimate instead.

A `transfer` can credit a user account (`tz…`) or a contract (`KT1…`); a `call-michelson` targets a `KT1…` contract and an entrypoint name given without its `%` prefix. Amounts are in mutez.

The `parameter` of a `call-michelson` is either binary Micheline (hex, without the `05` pack prefix) or a Michelson expression with an optional `type`, packed with `@tezos-x/octez.js-michel-codec`.

## Offline validation and its limits

The builders of `@tezos-x/octez.js-tezosx` check what they can without a node, and reject a call that the pinned kernel would refuse. The deprecated copies in `@tezos-x/octez.js-utils` do not make these checks: for example, they accept a `tz5` destination or an entrypoint name starting with `.` or `@`, and `toTransferParams` does not validate the gateway call.

- a `transfer` goes to a `tz1` to `tz4` account or a `KT1` contract; a `tz5` destination is rejected. The builders accept `tz4` because the pinned kernel can decode it, but `tz4` accounts can't be used on Tezos X yet (see [Support for Tezos X](https://trilitech.github.io/octez.js/pr-182/docs/26.0.0/tezosx_support.md#differences-between-tezos-x-and-tezos-layer-1));
- an entrypoint name starts with an ASCII letter, digit or underscore, may also contain `.`, `%` and `@`, and has at most 31 characters;
- Michelson strings may contain printable ASCII and line feeds only: for UTF-8 text, use a `bytes` literal if the receiving contract accepts bytes;
- a `call_evm` callback is `None` (the default) or `Some` contract address taking bytes; a user account is rejected. To target the default entrypoint, pass the bare `KT1` address: an explicit `%default` is kept, and the kernel rejects it.

An optional Michelson `type` hint is used to validate and encode the parameter. A `contract` type is checked offline as an address, and the hint itself is kept for encoding. This cannot prove the parameter type of the deployed entrypoint: simulate the call to check it.

The defaults (gateway address, gas limits) come from the kernel revision the package is pinned to, which is given in the package README. Check that the target network runs a compatible kernel.

## Cross-runtime aliases

Every address of one runtime has an alias in the other runtime. `getEthereumAlias` and
`getTezosAlias` compute it offline, without a node:

```js
import { getEthereumAlias, getTezosAlias } from '@tezos-x/octez.js-tezosx';

// EVM alias of a Tezos account or KT1 contract, for the kernel of the target network
const evmAlias = getEthereumAlias('tz1aygVpocoeEMU89vXk92sMHqPYFNZVgvrh', 'horus');

// KT1 alias of an EVM address (letter case is ignored)
const michelsonAlias = getTezosAlias('0x1234567890abcdef1234567890abcdef12345678');
```

The EVM alias depends on the Etherlink kernel: pass `ganesha` for Etherlink 7 and `horus` for
Etherlink 8. With Horus, the alias of a `tz1`, `tz2` or `tz3` account is recoverable: funds sent
to it by mistake on another EVM chain can be recovered with the Tezos key. Other addresses (`tz4`,
`tz5`, `KT1`) keep the formula of Ganesha. `getTezosAlias` is the same for both kernels.

A derived alias says nothing about the account itself: an alias can be derived before the
account or the alias is recorded on chain. The EVM node returns the same aliases through its
`tez_getTezosEthereumAddress` and `tez_getEthereumTezosAddress` RPCs.

`@tezos-x/octez.js-utils` also exports `getEthereumAlias(address)`, which always uses the Horus
formula, and the same `getTezosAlias`.

## Materializing an alias

On an Etherlink Horus kernel, an alias can also be recorded on chain (materialized) before it is
used. The gateways create it on request; an alias that already exists is left untouched. Two
builders prepare the unsigned, zero-value calls:

```js
import {
  buildEvmAliasMaterialization,
  buildTezosAliasMaterialization,
} from '@tezos-x/octez.js-tezosx';

// EVM alias of a Michelson account: an EVM transaction to the NAC precompile
const evmTransaction = buildEvmAliasMaterialization({
  kind: 'implicit',
  address: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx',
  publicKey: 'edpkuBknW28nW72KG6RoHtYW7p12T6GKc7nAbwYX5m8Wd9sDVC9yav',
});
const gas = await publicClient.estimateGas({ account: evmSender, ...evmTransaction });
await walletClient.sendTransaction({ ...evmTransaction, gas });

// KT1 alias of an EVM account: a transfer to the NAC gateway's `materialize_alias` entrypoint
const tezosTransfer = buildTezosAliasMaterialization({ address: evmAddress });
await Tezos.estimate.transfer(tezosTransfer);
const op = await Tezos.wallet.transfer(tezosTransfer).send();
```

For `buildEvmAliasMaterialization`, an implicit account (`tz1` to `tz4`) must come with its own
public key: the builder checks that the key matches the address. A Michelson contract is given as
`{ kind: 'contract', address: 'KT1…' }`, without a key; the gateway checks on chain that the
contract is native to the Michelson runtime.

For `buildTezosAliasMaterialization`, give the EVM address in lowercase or with its EIP-55
checksum. Add `publicKey` (the raw or uncompressed secp256k1 public key, in hex) for an externally
owned account that the kernel cannot recognize as native from its state; the builder checks that
the key hashes to the address.

Both builders validate their input offline (address, key, and the match between them), before
encoding the call. They cannot tell whether the kernel will accept it: for example, the EVM
precompiles and the NAC gateway cannot have an alias materialized. Estimate or simulate the call
on the target network before signing. The calls have zero value, but the sender still pays fees,
and the first creation of a KT1 alias can also burn storage.

## Moving from Ganesha to Horus

Etherlink 8 (the Horus kernel) changes how some aliases are computed. When a network you use moves
from Ganesha to Horus:

- **Recompute the EVM aliases of `tz1`, `tz2` and `tz3` accounts.** Horus gives them a new,
  recoverable alias, different from their Ganesha alias. Do not reuse aliases computed or stored
  for Ganesha: call `getEthereumAlias(address, 'horus')`.
- **Nothing moves to the new alias.** What the Ganesha alias of an account holds or was granted
  (tez, ERC-20 balances, NFTs, allowances) stays at that EVM address: the new alias starts
  without it. Check with each contract or service how to recover or grant it again.
- **Key stored aliases by network and kernel.** The same address has different aliases on a
  Ganesha network and on a Horus network: an alias saved without the network and kernel it was
  computed for cannot be told apart later.
- **Other aliases do not change.** The EVM alias of a `tz4`, `tz5` or `KT1` address, and the KT1
  alias of an EVM address (`getTezosAlias`), are computed the same way on both kernels.
- **Pick the kernel per network.** Pass the kernel that the target network runs. To check it,
  compare `getEthereumAlias` with the alias that the network's EVM node returns for a `tz1`
  address (`tez_getTezosEthereumAddress`).
- **Materialization needs Horus.** `buildEvmAliasMaterialization` and
  `buildTezosAliasMaterialization` target the Horus gateways.

`getEthereumAlias(address)` of `@tezos-x/octez.js-utils` takes no kernel: it always uses the Horus
formula.

## Operation hashes

A cross-runtime call is mirrored in the other runtime by a synthetic operation. To find it from the hash of the operation you sent, see [Tezos X cross-runtime operation hashes](https://trilitech.github.io/octez.js/pr-182/docs/26.0.0/utils.md#tezos-x-cross-runtime-operation-hashes).
