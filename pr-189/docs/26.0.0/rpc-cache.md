# RPC caching

## Description

The `RpcClientCache` class aims to improve the performance of dApps built using octez.js by reducing the number of calls made to the RPC.  

The constructor of the `RpcClientCache` class takes a `RpcClient` instance as a parameter and an optional `ttl` (time to live). By default, the `ttl` is of 1000 milliseconds. The `RpcClientCache` acts as a decorator over the RpcClient instance. The `RpcClient` responses will be cached for the period defined by the `ttl`.  

### Example of use: 

The following example shows how to integrate the `RpcClientCache` with the TezosToolkit:

```js
import { TezosToolkit } from '@tezos-x/octez.js';
import { RpcClient, RpcClientCache } from '@tezos-x/octez.js-rpc';

const rpcClient = new RpcClient('replace_with_RPC_URL');
const tezos = new TezosToolkit(new RpcClientCache(rpcClient));
```

## What is cached

- Read requests are cached by RPC URL, method and arguments. A request made while the same request
  is still in flight gets the same pending response, so the node is asked only once.
- Requests that change or simulate chain state aren't cached: forging, preapplying, simulating and
  injecting operations, running code or views, and the [BLS helpers](https://trilitech.github.io/octez.js/pr-189/docs/next/rpc_package.md#bls-helpers).
- A failed request is removed from the cache at once, so the next call sends it again instead of
  returning the same error until the `ttl` expires.
- An entry's expiry timer is cleared when the entry is replaced, expires, or is removed with
  `deleteAllCachedData()`, so a cleared cache doesn't keep a Node.js process running.
- Some `RpcClientInterface` methods are optional, such as `getBigMapValuesPage` and
  `aggregateProofs`. If the client you wrap doesn't implement one, calling it on the cache throws
  `UnsupportedActionError`.
