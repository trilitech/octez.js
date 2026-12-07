# Architecture: The TezosToolkit

This page describes how the `TezosToolkit` is put together internally. It is aimed at
contributors and at developers who want to understand or customise the moving parts of
octez.js rather than at first-time users. For a task-oriented introduction, start with the
[Quick Start](https://trilitech.github.io/octez.js/pr-187/docs/next/quick_start.md).

## The toolkit as a facade

`TezosToolkit` (exported from `@tezos-x/octez.js`) is the single entry point most applications
interact with. It does very little work itself: its job is to assemble and expose a set of
collaborating services, and to give them a shared configuration. In design-pattern terms it is
a *facade* over a dependency-injection container.

```js
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');
```

The constructor accepts either an RPC URL (a `RpcClient` is created for you) or any object
implementing `RpcClientInterface`. Internally the toolkit creates a `Context` (see
[Architecture: Framework & Context](https://trilitech.github.io/octez.js/pr-187/docs/next/arch_framework.md)) and wires the default service
implementations into it.

## What the toolkit exposes

The toolkit surfaces its services as properties. The most commonly used are:

- `tz` — account-level reads and operations (balance, delegate, reveal) via a `TzProvider`.
- `contract` — the contract-API surface (`ContractProvider`) for originating and calling
  contracts with a node-signed key. Also exposes `batch()` for grouping several operations
  into a single injection.
- `wallet` — the wallet-API surface for the same actions routed through a connected wallet,
  with its own `batch()` for the same purpose.
- `estimate` — fee, gas and storage estimation (`EstimationProvider`).
- `rpc` — the underlying `RpcClient`.
- `stream` — block/operation subscriptions.

The `contract` and `wallet` properties expose deliberately similar APIs over two different
execution paths. The contract API signs operations locally with a configured `Signer`; the
wallet API delegates signing and injection to an external wallet through a `WalletProvider`.
Choosing between them is an application decision, not a difference in capability — see the
[Wallet API](https://trilitech.github.io/octez.js/pr-187/docs/next/wallet_API.md) documentation.

## Configuring providers

Every replaceable part of the toolkit has a `set…Provider` method. When you pass an
implementation, it is used, and the shared `Context` is updated so that every other service sees
the change. What happens when you pass nothing depends on the setter (see
[Calling a setter without an argument](#calling-a-setter-without-an-argument)).

```js
import { TezosToolkit } from '@tezos-x/octez.js';
import { InMemorySigner } from '@tezos-x/octez.js-signer';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

// Swap in a signer; everything that signs now uses it.
Tezos.setSignerProvider(await InMemorySigner.fromSecretKey('edsk...'));
```

The main configuration points are:

| Method | Replaces | Default behaviour |
| --- | --- | --- |
| `setRpcProvider` | network transport | the `RpcClient` built from the constructor URL |
| `setSignerProvider` | signing | a no-op signer that cannot sign |
| `setForgerProvider` | local/remote forging | the local forger |
| `setWalletProvider` | wallet API backend | the legacy in-process wallet |
| `setStreamProvider` | subscriptions | polling-based subscription |
| `setPackerProvider` | data packing | packing via the node |
| `setReadProvider` | chain reads | reads via the RPC |
| `setParserProvider` | Micheline parsing | the Michel-codec parser |
| `setGlobalConstantsProvider` | global constant resolution | a no-op provider |
| `setInjectorProvider` | operation injection | injection via the node (`RpcInjector`) |

`setProvider` is a convenience that accepts several of these at once.

### Calling a setter without an argument

The setters don't all react the same way to a missing argument:

| Setter | With no argument |
| --- | --- |
| `setRpcProvider()` | Changes nothing: the toolkit keeps its current RPC client. |
| `setReadProvider()` | Restores the default read provider: reads go through the current RPC again and follow later RPC changes. |
| `setSignerProvider()`, `setForgerProvider()`, `setStreamProvider()`, `setWalletProvider()`, `setPackerProvider()`, `setGlobalConstantsProvider()`, `setParserProvider()`, `setInjectorProvider()` | Keep the provider already set. A default is installed only if none was set yet. |

`setProvider({ ... })` calls each of these setters with the matching option, or with nothing
when the option is omitted. So it leaves the RPC client and the other providers alone, but **it
restores the default read provider whenever `readProvider` is omitted**. If you use a custom
read provider, pass it again, or set the other providers with their own setters:

```js
Tezos.setReadProvider(myIndexerReader);

Tezos.setProvider({ signer });                               // reads are back on the RPC
Tezos.setProvider({ signer, readProvider: myIndexerReader }); // keeps the custom reader
Tezos.setSignerProvider(signer);                             // keeps the custom reader
```

### Reads after an RPC provider change

Chain reads (balances, contract storage, big maps including
[paged big map values](https://trilitech.github.io/octez.js/pr-187/docs/next/maps_bigmaps.md#read-big-map-values-page-by-page), blocks, protocol
constants) go through the read provider. Unless you install one yourself, the toolkit uses an
`RpcReadAdapter` over the current
`RpcClient`.

That default follows RPC provider changes. When you switch nodes with `setRpcProvider(url)`, or pass `rpc` to
`setProvider`, the toolkit rebuilds its default read provider on the new client, so reads and
operations use the same node:

```js
const Tezos = new TezosToolkit('https://node-a.example.org');
Tezos.setRpcProvider('https://node-b.example.org');
await Tezos.tz.getBalance('tz1...'); // read from node-b
```

A read provider you set explicitly stays in place when the RPC provider changes. This includes an indexer
adapter, a cache, a read provider installed by an extension, and an `RpcReadAdapter` you built
for another endpoint. Reads keep going to it until you replace it. To go back to the default, call
`setReadProvider()` with no argument: reads then use the current RPC and follow later RPC provider changes
again.

A read that has already started finishes on the provider it started with. Only reads started
after the switch use the new node.

## Subscriptions

`Tezos.stream` provides subscriptions to new heads, blocks, operations and contract events. See
[Subscribing to the chain](https://trilitech.github.io/octez.js/pr-187/docs/next/events.md#subscribing-to-the-chain) for how to use and
configure them. This section describes how the default stream provider works.

### How polling works

The default stream provider, `PollingSubscribeProvider`, polls the node in two steps:

1. At every polling interval it asks for the hash of the current head (`getBlockHash('head')`),
   a small request.
2. Only when that hash differs from the last block it delivered does it fetch the full block
   (`getBlock(hash)`). Block, operation and event subscriptions are built from that block.

Most ticks return a hash that has already been seen, so the node is asked for each full block
once, not at every tick. Both steps go through the toolkit's read provider.

A slow request doesn't pile up: while a hash or block request is in flight, the ticks that fall
due are skipped. If fetching the full block fails, the next tick that returns the same hash
retries it, so the block isn't silently missed.

## Why it is built this way

Keeping the toolkit thin and pushing behaviour into pluggable providers means an application can
replace any single concern — sign on a Ledger, forge remotely, read through a cache, or talk to
a mock RPC in tests — without the rest of the library needing to know. The toolkit's only
responsibilities are assembly and exposing a stable public surface.

Continue with [Architecture: Framework & Context](https://trilitech.github.io/octez.js/pr-187/docs/next/arch_framework.md) to see how the
`Context` ties these providers together.
