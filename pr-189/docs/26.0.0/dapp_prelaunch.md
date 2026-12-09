# dApp best practices checklist

Go through this checklist while you build your Tezos dApp, and again before you publish it. Each
point prevents a class of bugs or improves what your users see.

## RPC node

- **Use a reliable RPC node.** Run your own node if you expect significant traffic, or use a paid
  hosted node. Public nodes are listed in [RPC nodes](https://trilitech.github.io/octez.js/pr-189/docs/next/rpc_nodes.md#community-nodes).
  Test your dApp against the node you will use in production: public nodes may rate-limit
  requests or refuse some endpoints (for example, listing big-map values).
- **Know the retry policy.** `@tezos-x/octez.js-http-utils` retries a failed request once by default,
  for transport errors and for HTTP `429`, `502`, `503` and `504`, and honours a `Retry-After`
  header. Set `OCTEZJS_HTTP_RETRY_COUNT` to change the number of retries, or to `0` to turn
  retries off. See [RPC package](https://trilitech.github.io/octez.js/pr-189/docs/next/rpc_package.md).
- **Make fewer requests.** Create one `TezosToolkit` and share it. Read chain data again only when
  you need it: frameworks rerender often (React `useEffect`, Vue watchers, Svelte stores), and
  each unnecessary request slows your dApp and loads the node. `RpcClientCache` caches RPC reads
  for a short time (see [RPC cache](https://trilitech.github.io/octez.js/pr-189/docs/next/rpc-cache.md)).

## Wallet

- **Create one wallet instance.** Create a single `BeaconWallet` (from
  `@tezos-x/octez.js-dapp-wallet`) and share it through your framework's shared state (React
  context, Vue provide/inject, a Svelte store). Several instances may conflict when they forge
  or sign operations.
- **Install the wallet once.** Call `Tezos.setWalletProvider(wallet)` once. When the user switches
  account in the same wallet, read the new account with
  `Tezos.wallet.pkh({ forceRefetch: true })`, for example when the wallet reports a new active
  account (see [the Wallet API](https://trilitech.github.io/octez.js/pr-189/docs/next/wallet_API.md#subscribing-to-events)).
- **Test with the wallets your users have.** Test with browser extension wallets and mobile
  wallets, on a test network such as Shadownet, before mainnet.
- **Let users disconnect.** Offer a way to disconnect, with `wallet.disconnect()`.

## Operations

- **Call entrypoints with `methodsObject`.** `contract.methodsObject.<entrypoint>(params)` takes
  the parameters as an object named after the entrypoint's annotations, which avoids the
  ordering mistakes of positional arguments.
- **Estimate, or set limits you have checked.** Estimate fees, gas and storage limits before
  sending (see [Estimate operations](https://trilitech.github.io/octez.js/pr-189/docs/next/estimate.md)), or set fixed limits you have measured.
  Fixed limits save RPC calls, but limits that are too low get operations rejected or
  backtracked.
- **Wait for the confirmation, then check the status.** `await op.confirmation()` resolves when the
  operation is included. With the Wallet API, then check `await op.status() === 'applied'`
  before telling the user that the operation succeeded: an included operation can still have
  failed, been backtracked or skipped. Before an action you cannot undo, wait until the block is
  final (see [Operation flow](https://trilitech.github.io/octez.js/pr-189/docs/next/operation_flow.md)).
- **Explain failures.** Show a clear message when an operation fails, and say why when you can:
  `TezosOperationError` carries the errors returned by the node, and a `FAILWITH` value can be
  read as described in [FAILWITH errors](https://trilitech.github.io/octez.js/pr-189/docs/next/failwith_errors.md).

## Data

- **Keep big numbers as `BigNumber`.** Michelson integers have arbitrary precision. octez.js
  returns them as `BigNumber` values (`bignumber.js`): keep them as such, and format them only for
  display, so that long values are neither rounded nor shown in scientific notation.
- **Pack big-map keys locally.** Set `Tezos.setPackerProvider(new MichelCodecPacker())`. Big-map
  lookups then pack keys locally, which saves one RPC call per lookup.
- **Handle nodes that refuse to list big-map values.** Listing big-map values (`getValuesPage`,
  `listValues`) throws `BigMapValuesAccessDeniedError` when the node refuses it, as many public
  nodes do. Fall back to an indexer, or read values by key.
- **Validate user input.** Check addresses with `validateAddress` or `isValidAddress` from
  `@tezos-x/octez.js-utils` before using them in an operation.

## Production

- **Report errors.** An error reporting tool shows you the errors your users get.
- **Keep octez.js up to date.** Read the changelog before each upgrade: releases include security
  fixes and may change behaviour.
