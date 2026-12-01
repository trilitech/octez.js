# dApp best practices checklist

Go through this checklist while you build your Tezos dApp, and again before you publish it. Each
point prevents a class of bugs or improves what your users see.

## RPC node

- **Use a reliable RPC node.** Run your own node if you expect significant traffic, or use a paid
  hosted node. Public nodes are listed in [RPC nodes](https://trilitech.github.io/octez.js/pr-181/docs/next/rpc_nodes.md#list-of-community-run-nodes).
  Test your dApp against the node you will use in production: public nodes may rate-limit
  requests or refuse some endpoints (for example, listing big-map values).
- **Know the retry policy.** `@tezos-x/octez.js-http-utils` retries a failed request once by default,
  for transport errors and for HTTP `429`, `502`, `503` and `504`, and honours a `Retry-After`
  header. Set `OCTEZJS_HTTP_RETRY_COUNT` to change the number of retries, or to `0` to turn
  retries off. See [RPC package](https://trilitech.github.io/octez.js/pr-181/docs/next/rpc_package.md).
- **Use the same network for the toolkit and the wallet.** The RPC URL of `TezosToolkit` and the
  `network` of `BeaconWallet` must name the same network. Take both from your build configuration
  (environment variables) rather than from the code, so that each build targets one network.
- **Check CORS from your domain.** In a browser, the node must accept cross-origin requests from
  the origin of your dApp. Check it from the production domain, and from its subdomains if you use
  them.
- **Make fewer requests.** Create one `TezosToolkit` and share it. Read chain data again only when
  you need it: frameworks rerender often (React `useEffect`, Vue watchers, Svelte stores), and
  each unnecessary request slows your dApp and loads the node. `RpcClientCache` caches RPC reads
  for a short time (see [RPC cache](https://trilitech.github.io/octez.js/pr-181/docs/next/rpc-cache.md)). Keep that time short (one second by
  default): with a longer one, a read just after `confirmation()` may return the balance or the
  storage from before the operation.
- **Load each contract once.** `Tezos.wallet.at(address)` and `Tezos.contract.at(address)` read
  the contract's script and entrypoints from the node at every call. Keep the result (or the
  promise) per address instead of calling `at` again in each component or click handler.

## Wallet

- **Create one wallet instance.** Create a single `BeaconWallet` (from
  `@tezos-x/octez.js-dapp-wallet`) and share it through your framework's shared state (React
  context, Vue provide/inject, a Svelte store). Several instances may conflict when they forge
  or sign operations.
- **Install the wallet once.** Call `Tezos.setWalletProvider(wallet)` once. When the user switches
  account in the same wallet, read the new account with
  `Tezos.wallet.pkh({ forceRefetch: true })`, for example when the wallet reports a new active
  account (see [the Wallet API](https://trilitech.github.io/octez.js/pr-181/docs/next/wallet_API.md#subscribing-to-events)).
- **Use your own WalletConnect project.** WalletConnect works without configuration, with a
  `projectId` shared by the ecosystem. For production, register your own `projectId` at
  [Reown](https://dashboard.reown.com/), limit it to your dApp's domains, and pass it in
  `walletConnectOptions.projectId` (see [the Wallet API](https://trilitech.github.io/octez.js/pr-181/docs/next/wallet_API.md#--tzip-10-wallet)).
- **Test with the wallets your users have.** Test with browser extension wallets and mobile
  wallets, on a test network such as Shadownet, before mainnet.
- **Let users disconnect.** Offer a way to log out, with `wallet.disconnect()`.
  `wallet.clearActiveAccount()` is for switching accounts: it leaves the rest of the session in
  storage, such as the Matrix relay node in use (see
  [Disconnecting the wallet](https://trilitech.github.io/octez.js/pr-181/docs/next/wallet_API.md#disconnecting-the-wallet)).

## Operations

- **Call entrypoints with `methodsObject`.** `contract.methodsObject.<entrypoint>(params)` takes
  the parameters as an object named after the entrypoint's annotations, which avoids the
  ordering mistakes of positional arguments.
- **Send the operations of one user action in a batch.** The operations of an account are
  ordered by its counter: an operation sent before the previous one is included is rejected.
  When an action needs several operations (for example, an approval and then a call), send them
  with the [Batch API](https://trilitech.github.io/octez.js/pr-181/docs/next/batch-api.md): one signature covers them all, and the chain applies
  all of them or none.
- **Forge locally.** The toolkit forges operations locally by default. Keep this default, or use
  `CompositeForger` to compare the local bytes with the node's: forging with `RpcForger` alone
  means signing bytes produced by the node (see [Forger](https://trilitech.github.io/octez.js/pr-181/docs/next/forger.md)). This applies when
  your dApp signs; with the Wallet API, the wallet forges.
- **Estimate, or set limits you have checked.** Estimate fees, gas and storage limits before
  sending (see [Estimate operations](https://trilitech.github.io/octez.js/pr-181/docs/next/estimate.md)), or set fixed limits you have measured.
  To estimate a contract call, pass `method.toTransferParams()` to `Tezos.estimate.transfer`.
  Fixed limits save RPC calls, but limits that are too low get operations rejected or
  backtracked.
- **Wait for the confirmation, then check the status.** `await op.confirmation()` resolves when the
  operation is included. With the Wallet API, then check `await op.status() === 'applied'`
  before telling the user that the operation succeeded: an included operation can still have
  failed, been backtracked or skipped.
- **Explain failures.** Show a clear message when an operation fails, and say why when you can:
  `TezosOperationError` carries the errors returned by the node, and a `FAILWITH` value can be
  read as described in [FAILWITH errors](https://trilitech.github.io/octez.js/pr-181/docs/next/failwith_errors.md).

## Data

- **Keep big numbers as `BigNumber`.** Michelson integers have arbitrary precision. octez.js
  returns them as `BigNumber` values (`bignumber.js`): keep them as such, and format them only for
  display, so that long values are neither rounded nor shown in scientific notation. To show an
  amount in tez or in a token's unit, shift it by the number of decimals (`shiftedBy(-6)` for
  mutez) instead of dividing a JavaScript number.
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
