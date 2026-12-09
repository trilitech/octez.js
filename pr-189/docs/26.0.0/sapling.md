# Sapling Toolkit

Sapling is a protocol allowing private transactions in a decentralized environment.
Sapling was introduced in Tezos in the Edo protocol. Refer to the Tezos documentation for more information on Sapling: https://octez.tezos.com/docs/active/sapling.html

>[!NOTE]
> We use the term "shielded set" rather than "shielded pool" in our documentation. While both terms refer to the collection of shielded assets in a Sapling contract, "shielded set" more accurately reflects that assets are kept separately with only amounts and ownership identities being private on-chain, rather than being commingled together. This distinction is important for accurate understanding of how Sapling privacy works. See the [Tezos Agora discussion](https://forum.tezosagora.org/t/growing-the-shielded-set-on-tezos/6922) for more context.

## Keys

**Spending key**

The spending key is used to spend tokens. It must be handled securely to prevent funds from being lost or stolen.

octez.js offers support for encrypted/unencrypted spending keys and mnemonics. Refer to the following link for more information: [InMemorySpendingKey](./sapling_in_memory_spending_key.md)

**Proving key**

The proving key can be used to generate proof without allowing tokens to be spent. Zero-knowledge proofs can be created with either the spending or the proving key. In cases where the device holding the spending key is computationally or memory-limited, such as a hardware wallet, proofs can be produced on a separate device using the proving key.

**Viewing key**

The viewing key is derived from the spending key. This key can be used to view all incoming and outgoing transactions. It must be handled securely to prevent a loss of privacy, as anyone accessing it can see the transaction history and the balance.

Refer to the following link for more information: [InMemoryViewingKey](./sapling_in_memory_viewing_key.md)

**Sapling address**

Sapling addresses are used to receive tokens. They are derived from the viewing key.

Here is an example on how to retrieve addresses: [InMemoryViewingKey](./sapling_in_memory_viewing_key.md#how-to-retrieve-payment-addresses-from-the-viewing-key)

# Sapling toolkit

The `@tezos-x/octez.js-sapling` package provides a `SaplingToolkit` class that surfaces all of the Sapling capabilities, allowing it to read from a Sapling state and prepare transactions.

The constructor of the `SaplingToolkit` takes the following properties:
- the first parameter is an object containing:
  - a `saplingSigner` property, an instance of `InMemorySpendingKey` as the spending key is needed to prepare and sign transactions that spend tokens.
  - an optional `saplingProver` property which can be an instance of `InMemoryProvingKey` if you want to generate the proofs from a proving key rather than the spending key.
- the second parameter is an object containing:
  - the address of the Sapling contract (string)
  - the memo size of the corresponding Sapling contract, in bytes (number)
  - an optional Sapling id that must be specified if the contract contains more than one Sapling state.
  - an optional `outputOrder`, `'preserve'` (default) or `'randomized'`; see [Output order](#output-order).
- an instance of a class implementing the `TzReadProvider` interface, which allows getting data from the blockchain
- it is possible to specify a different packer than the `MichelCodecPacker`, which is used by default

Here is an example of how to instantiate a `SaplingToolkit`:

```ts
import { TezosToolkit, RpcReadAdapter } from '@tezos-x/octez.js';
import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
import { RpcClient } from '@tezos-x/octez.js-rpc';

const tezos = new TezosToolkit('https://rpc.shadownet.teztnets.com');
const readProvider = new RpcReadAdapter(new RpcClient('https://YOUR_PREFERRED_RPC_URL'));
const saplingContract = await tezos.contract.at('KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek');

const inMemorySpendingKey = await InMemorySpendingKey.fromMnemonic('YOUR_MNEMONIC');

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: saplingContract.address, memoSize: 8 },
    readProvider
)
```

## Memo size

A Sapling contract fixes the memo size in **bytes**, and every memo is encoded as UTF-8 before it
is stored. The limit therefore applies to the encoded bytes, not to the number of characters:

- ASCII characters take 1 byte each, so `'test'` uses 4 bytes;
- accented and other non-ASCII characters take 2 to 4 bytes each: `'café'` uses 5 bytes and an
  emoji such as `'🌮'` uses 4 bytes on its own.

When you prepare a transaction, octez.js checks every memo against the memo size given to
`SaplingToolkit`. A memo that is too long is rejected with an `InvalidMemo` error, which reports the
memo's UTF-8 byte length and the limit. The check runs before any proof is generated. A transaction
without a memo uses an empty memo.

```js
// memoSize: 8
await saplingToolkit.prepareShieldedTransaction([
  { to: 'zet1...', amount: 1, memo: 'cafécafé' }, // 10 bytes: throws InvalidMemo
]);
```

## Output order

By default, a transaction keeps its outputs in the order you list the recipients, and the change
that comes back to you, if any, is added last. Since change is always the last output, anyone who
knows this rule can tell which output is the change.

Sapling already hides the amount and the recipient of each shielded output, but not the order of
the outputs. With the default order, an observer can tell which output is the change, and so how
many outputs went to other recipients. Randomizing the order removes that signal. It is a small
privacy hardening, not a new privacy guarantee.

Set `outputOrder: 'randomized'` in the second `SaplingToolkit` argument to shuffle the outputs
instead. It applies to shielded transactions and to Sapling transactions, change included.
Leaving the option out, or setting `'preserve'`, keeps the default order.

```ts
const saplingToolkit = new SaplingToolkit(
  { saplingSigner: inMemorySpendingKey },
  { contractAddress: saplingContract.address, memoSize: 8, outputOrder: 'randomized' },
  readProvider
);
```

How it works:

- The outputs are shuffled once they are complete (proofs and ciphertexts included), just before
  the binding signature is created. Amounts, memos, recipients and inputs don't change, only their
  position.
- The shuffle draws from `globalThis.crypto.getRandomValues`. If no randomness is available, the
  transaction is rejected before the binding signature is created.
- A shuffle can leave the outputs in their original order. With zero or one output, there is
  nothing to shuffle.
- Any other `outputOrder` value throws an `InvalidSaplingOutputOrderError` when the toolkit is
  created. It is exported by `@tezos-x/octez.js-sapling` and extends `ParameterValidationError`
  from `@tezos-x/octez.js-core`.

Things to keep in mind:

- In randomized mode, the position of an output, and of the matching entry in the transaction
  history, can change. Don't rely on position to find a recipient or the change.
- The option only affects the default transaction builder. If you pass your own `saplingTxBuilder`
  to `SaplingToolkit`, the toolkit doesn't shuffle its result: ordering, randomness and option
  checks are up to your builder.
- Randomizing the order is not anonymity. The number of outputs, the public amounts of deposits
  and withdrawals, and timing stay visible, and can still link transactions to users.

## Sapling parameters

Building Sapling proofs needs the Sapling spend and output parameters (about 50 MB). octez.js
downloads them the first time a proof is needed and checks each file against a pinned SHA-256
digest before use. Pick the source with `initSapling`, before any Sapling operation, and call
`preloadSaplingParams` if you want to download them ahead of time:

```js
import { initSapling, preloadSaplingParams } from '@tezos-x/octez.js-sapling';

await initSapling({ params: { source: 'octez.js' } }); // default; or { source: 'zcash' }
await preloadSaplingParams();
```

You can also give your own URLs (`spendParamsUrl`/`outputParamsUrl` with their
`spendParamsSha256`/`outputParamsSha256` digests), or local files in Node.js
(`spendParamsPath`/`outputParamsPath`). Once loading has started, the source can no longer be
changed: later calls to `initSapling` have no effect.

### When loading fails

Loading errors are raised as `SaplingParamsError`. Its `code` tells you what went wrong, `source`
says which source was in use (`'octez.js'`, `'zcash'`, `'custom'` or `'local'`), and `cause`
carries the underlying error when there is one:

| `code` | Meaning |
| --- | --- |
| `SAPLING_PARAMS_FETCH_FAILED` | The download failed: network error, non-2xx HTTP status, or the connection broke while the file was being read. |
| `SAPLING_PARAMS_HASH_MISMATCH` | A file was downloaded or read but its SHA-256 digest is not the expected one. It is not used. |
| `SAPLING_PARAMS_UNSUPPORTED_RUNTIME` | The runtime can't verify or read the files: `globalThis.crypto.subtle` is missing, or local paths were used outside Node.js. |
| `SAPLING_PARAMS_INVALID_CONFIG` | The `params` option is incomplete, for example only one of the two URLs or paths, or custom URLs without their digests. |

A failed load isn't cached. The next Sapling operation, or another call to
`preloadSaplingParams`, tries again, so a temporary network failure can be retried:

```js
import { preloadSaplingParams, SaplingParamsError } from '@tezos-x/octez.js-sapling';

try {
  await preloadSaplingParams();
} catch (e) {
  if (e instanceof SaplingParamsError && e.code === 'SAPLING_PARAMS_FETCH_FAILED') {
    // retry later
  }
  throw e;
}
```

## How to retrieve my balance in the Sapling shielded set?

When calling the `getSaplingTransactionViewer` method of the `SaplingToolkit` class, an instance of the `SaplingTransactionViewer` class is returned. The `SaplingTransactionViewer` class allows retrieving and decrypting Sapling transactions for the specified viewing key and calculating the unspent balance.

For each entry in the shielded set, the `SaplingTransactionViewer` class will try to decrypt them using the viewing key as if it were the receiver. If a ciphertext is successfully decrypted, the configured account was the receiver of the output. The `SaplingTransactionViewer` will find which inputs were not spent by computing their nullifier. If an input is spent, its nullifier will be in the Sapling state. If the nullifier is not present, the input has not been spent, and its value will be considered in the calculated balance.

Note that the balance is represented in mutez.

The balance can be retrieved as follows:

```js
import { RpcReadAdapter } from '@tezos-x/octez.js';
import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
import { RpcClient } from '@tezos-x/octez.js-rpc';

// Alice spending key
const aliceSk = 'sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L';

const inMemorySpendingKey = new InMemorySpendingKey(aliceSk);

const readProvider = new RpcReadAdapter(new RpcClient('https://rpc.shadownet.teztnets.com'));

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: 'KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek', memoSize: 8 },
    readProvider
);

saplingToolkit.getSaplingTransactionViewer()
  .then((txViewer) => {
    console.log(`Fetching Alice balance in the shielded set...`);
    return txViewer.getBalance();
  })
  .then((balance) => console.log(`Alice's balance is ${balance.toString()} mutez`))
  .catch((error) => console.log(`Error: ${JSON.stringify(error, null, 2)}`));
```

## How to retrieve my transaction history?

The `SaplingTransactionViewer` class exposes a method called `getIncomingAndOutgoingTransactions` which allows decrypting the transactions received and sent based on the viewing key. Information like the value in mutez, the memo or the payment address can be retrieved as well as if the input is spent for the incoming ones.

Example:

```js
import { RpcReadAdapter } from '@tezos-x/octez.js';
import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
import { RpcClient } from '@tezos-x/octez.js-rpc';

// Alice spending key
const aliceSk = 'sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L';

const inMemorySpendingKey = new InMemorySpendingKey(aliceSk);

const readProvider = new RpcReadAdapter(new RpcClient('https://rpc.shadownet.teztnets.com'));

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: 'KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek', memoSize: 8 },
    readProvider
);

saplingToolkit.getSaplingTransactionViewer()
  .then((txViewer) => {
    console.log(`Fetching Alice's history of transactions in the shielded set...`);
    return txViewer.getIncomingAndOutgoingTransactions();
  })
  .then((history) => console.log(`Alice's transaction history is ${JSON.stringify(history, null, 2)}`))
  .catch((error) => console.log(`Error: ${JSON.stringify(error, null, 2)}`));
```

## How to prepare a shielded transaction?

A shielded transaction allows sending tokens from a Tezos account (tz1, tz2, tz3) to a Sapling address (zet). The `prepareShieldedTransaction` method of the `SaplingToolkit` takes an array of `ParametersSaplingTransaction`, making it possible to send tez to multiple addresses at once if needed.

The `ParametersSaplingTransaction` is an object made of:
- a `to` property, which is the destination address (zet)
- an `amount` property, which is the amount to shield in tez by default
- an optional `memo` whose UTF-8 encoding cannot be longer than the memo size (see [Memo size](#memo-size))
- an optional `mutez` property that must be set to true if the specified amount is in mutez rather than tez

The `prepareShieldedTransaction` method returns the crafted Sapling transaction parameter but does not perform any change on the shielded set. A subsequent step where the Sapling transaction parameter is submitted to the smart contract must be done. Note that in a case of a shielded transaction, the shielded amount must be sent along when calling the smart contract to transfer the tez to the shielded set, or it will result in an error.

Here is an example of how to prepare and inject a shielded transaction using octez.js:

```js
// import { TezosToolkit, RpcReadAdapter } from '@tezos-x/octez.js';
// import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
// import { RpcClient } from '@tezos-x/octez.js-rpc';

const saplingContractAddress = 'KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek'
const rpcUrl = 'https://rpc.shadownet.teztnets.com';
const readProvider = new RpcReadAdapter(new RpcClient(rpcUrl));
// const Tezos = new TezosToolkit(rpcUrl);
// Note: you need to set up your signer on the TezosToolkit as usual

// Alice spending key
const aliceSk = 'sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L';

const inMemorySpendingKey = new InMemorySpendingKey(aliceSk);

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: saplingContractAddress, memoSize: 8 },
    readProvider
);

inMemorySpendingKey.getSaplingViewingKeyProvider()
  .then((inMemoryViewingKey) => {
    console.log(`Fetching a payment address for Alice (zet)...`);
    return inMemoryViewingKey.getAddress();
  })
  .then((paymentAddress) => {
    console.log(`Alice's payment address is: ${paymentAddress.address}`);
    console.log(`Preparing the shielded transaction...`);
    return saplingToolkit.prepareShieldedTransaction([{
        to: paymentAddress.address,
        amount: 3,
        memo: 'test',
        mutez: false // set to false by default
    }]);
  })
  .then((shieldedTx) => {
    console.log(`The sapling transaction parameter is: ${shieldedTx}`);
    Tezos.contract.at(saplingContractAddress)
    .then((saplingContract) => {
        console.log(`Injecting the Sapling transaction using the ContractAbstraction...`);
        // The amount MUST be specified in the send method to transfer the 3 tez to the shielded set
        return saplingContract.methodsObject.default([shieldedTx]).send({ amount: 3 });
    })
    .then((op) => {
        console.log(`Waiting for ${op.hash} to be confirmed...`);
        return op.confirmation(1).then(() => op.hash);
    })
    .then((hash) => console.log(`Operation injected: https://shadownet.tzkt.io/${hash}`))
  })
  .catch((error) => console.log(`Error: ${(error)}`));
```

## How to prepare a Sapling transaction?

A Sapling transaction allows sending tokens from an address (zet) to an address (zet). The `prepareSaplingTransaction` method of the `SaplingToolkit` takes an array of `ParametersSaplingTransaction`, making it possible to send tez to multiple addresses at once if needed.

The `ParametersSaplingTransaction` is an object made of:
- a `to` property, which is the destination address (zet)
- an `amount` property, which is the amount to shield in tez by default
- an optional `memo` whose UTF-8 encoding cannot be longer than the memo size (see [Memo size](#memo-size))
- an optional `mutez` property that must be set to true if the specified amount is in mutez rather than tez

The `prepareSaplingTransaction` method returns the crafted Sapling transaction parameter but does not perform any change on the shielded set. A subsequent step where the Sapling transaction parameter is submitted to the smart contract must be done.

>[!NOTE]
> A user should not use their own account (tz1, tz2, tz3) to submit a Sapling transaction but rather have a third party inject it.

Here is an example of how to prepare and inject a Sapling transaction using octez.js:

```js
// import { TezosToolkit, RpcReadAdapter } from '@tezos-x/octez.js';
// import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
// import { RpcClient } from '@tezos-x/octez.js-rpc';

const saplingContractAddress = 'KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek'
const rpcUrl = 'https://rpc.shadownet.teztnets.com';
const readProvider = new RpcReadAdapter(new RpcClient(rpcUrl));
// const Tezos = new TezosToolkit(rpcUrl);
// Note: you need to set up your signer on the TezosToolkit as usual

// Alice spending key
const aliceSk = 'sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L';

const inMemorySpendingKey = new InMemorySpendingKey(aliceSk);

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: saplingContractAddress, memoSize: 8 },
    readProvider
);

console.log(`Preparing the sapling transaction...`);
saplingToolkit.prepareSaplingTransaction([{
    to: 'zet14CMN2T4x1f8sgXeAGWQwczSf6SJ8bm8nyP2Tg7HJn2VmtPtB2nE2q7MMgdmMEwpGQ',
    amount: 3,
    memo: 'test',
    mutez: false // set to false by default
}])
.then((saplingTx) => {
    console.log(`The sapling transaction parameter is: ${saplingTx}`);
    Tezos.contract.at(saplingContractAddress)
    .then((saplingContract) => {
        console.log(`Injecting the Sapling transaction using the ContractAbstraction...`);
        return saplingContract.methodsObject.default([saplingTx]).send();
    })
    .then((op) => {
        console.log(`Waiting for ${op.hash} to be confirmed...`);
        return op.confirmation(1).then(() => op.hash);
    })
    .then((hash) => console.log(`Operation injected: https://shadownet.tzkt.io/${hash}`))
})
.catch((error) => console.log(`Error: ${(error)}`));
```

## How to prepare an unshielded transaction?

An unshielded transaction allows sending tokens from an address (zet) to a Tezos address (tz1, tz2, tz3). The `prepareUnshieldedTransaction` method of the `SaplingToolkit` takes a single `ParametersUnshieldedTransaction`.

The `ParametersUnshieldedTransaction` is an object made of:
- a `to` property, which is the destination  account (tz1, tz2, tz3)
- an `amount` property, which is the amount to shield in tez by default
- an optional `mutez` property that must be set to true if the specified amount is in mutez rather than tez

The `prepareUnshieldedTransaction` method returns the crafted Sapling transaction parameter but does not perform any change on the shielded set. A subsequent step where the Sapling transaction parameter is submitted to the smart contract must be done to retrieve the tokens from the shielded set.

Here is an example of how to prepare and inject an unshielded transaction using octez.js:

```js
// import { TezosToolkit, RpcReadAdapter } from '@tezos-x/octez.js';
// import { SaplingToolkit, InMemorySpendingKey } from '@tezos-x/octez.js-sapling';
// import { RpcClient } from '@tezos-x/octez.js-rpc';

const saplingContractAddress = 'KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek'
const rpcUrl = 'https://rpc.shadownet.teztnets.com';
const readProvider = new RpcReadAdapter(new RpcClient(rpcUrl));
// const Tezos = new TezosToolkit(rpcUrl);
// Note: you need to set up your signer on the TezosToolkit as usual

// Alice spending key
const aliceSk = 'sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L';

const inMemorySpendingKey = new InMemorySpendingKey(aliceSk);

const saplingToolkit = new SaplingToolkit(
    { saplingSigner: inMemorySpendingKey },
    { contractAddress: saplingContractAddress, memoSize: 8 },
    readProvider
);

console.log(`Preparing the unshielded transaction...`);
saplingToolkit.prepareUnshieldedTransaction({
    to: 'tz1hDFKpVkT7jzYncaLma4vxh4Gg6JNqvdtB',
    amount: 20,
    mutez: true // set to false by default
})
.then((unshieldedTx) => {
    console.log(`The sapling transaction parameter is: ${unshieldedTx}`);
    Tezos.contract.at(saplingContractAddress)
    .then((saplingContract) => {
        console.log(`Injecting the Sapling transaction using the ContractAbstraction...`);
        return saplingContract.methodsObject.default([unshieldedTx]).send();
    })
    .then((op) => {
        console.log(`Waiting for ${op.hash} to be confirmed...`);
        return op.confirmation(1).then(() => op.hash);
    })
    .then((hash) => console.log(`Operation injected: https://shadownet.tzkt.io/${hash}`))
})
.catch((error) => console.log(`Error: ${(error)}`));
```

## Custom bound data

The `SaplingToolkit` encodes the bound data the way the shielded-tez contract expects. For a contract whose bound data is different, `@tezos-x/octez.js-sapling` also exports the lower-level `SaplingTransactionBuilder` and `SaplingForger`. Your application encodes the bound data for its contract and passes the same bytes to the builder and to the forger:

```ts
import { RpcReadAdapter, TezosToolkit } from '@tezos-x/octez.js';
import { packDataBytes } from '@tezos-x/octez.js-michel-codec';
import {
  InMemorySpendingKey,
  SaplingForger,
  SaplingTransactionBuilder,
  initSapling,
} from '@tezos-x/octez.js-sapling';
import BigNumber from 'bignumber.js';

await initSapling(); // load the proving parameters before building proofs

const Tezos = new TezosToolkit('https://rpc.shadownet.teztnets.com');
const saplingSigner = new InMemorySpendingKey('sask27SLmU9herddHz4qFJBLMjWYMbJF8RtS579w9ej9mfCYK7VUdyCJPHK8AzW9zMsopGZEkYeNjAY7Zz1bkM7CGu8eKLzrjBLTMC5wWJDhxiK91ahA29rhDRsHdJDV2u2jFwb2MNUix8JW7sAkAqYVaJpCehTBPgRQ1KqKwqqUaNmuD8kazd4Q8MCWmgbWs21Yuomdqyi9FLigjRp7oY4m5adaVU19Nj1AHvsMY2tePeU2L');
const forger = new SaplingForger();
const builder = new SaplingTransactionBuilder(
  { saplingSigner },
  forger,
  { contractAddress: 'KT1...', memoSize: 8 },
  new RpcReadAdapter(Tezos.rpc)
);

// Example of contract-specific bound data: a packed recipient address
const boundData = Buffer.from(
  packDataBytes({ string: 'tz1...' }, { prim: 'address' }).bytes,
  'hex'
);
const amount = new BigNumber(1000000); // in base units

// Shielded deposit
const deposit = await builder.createShieldedTx(saplingParams, amount, boundData);

// Private transfer or withdrawal (an empty list of recipients withdraws)
const spend = await builder.createSaplingTx([], amount, boundData, chosenInputs);
const transaction = forger.forgeSaplingTransaction({ ...spend, root, boundData });
```

Your application supplies what the toolkit would otherwise work out for you:

- the recipients (`saplingParams`), with amounts in base units, as a `BigNumber` or another `BigNumber.Value`; amounts are not converted from tez to mutez;
- the spendable inputs to use (`chosenInputs`), with their total value, which must cover the amount;
- the Sapling root of the state the inputs were selected from (`root`).

`SaplingToolkit.prepareUnshieldedTransaction` keeps its own encoding of the recipient key hash. The low-level builder does not validate recipients and does not select inputs: both are left to your application. In particular, `createSaplingTx` does not check that the selected inputs cover the amount, as the toolkit does. A withdrawal that spends inputs always creates a payback note, even when its value is zero.

The types used by these methods (`Input`, `SaplingTransactionParams`, `SaplingContractDetails`, `SaplingTransaction` and `SaplingTransactionInputSelection`) are exported as well.

# SaplingTransactionViewer

We don't require the spending key to retrieve the balance and transaction history. It can be done using the viewing key and the SaplingTransactionViewer class.

The constructor of the `SaplingTransactionViewer` takes the following properties:
- an instance of `InMemoryViewingKey`
- the second parameter is an object containing:
  - the address of the Sapling contract or a Sapling id if the contract contains more than one Sapling state.
- an instance of a class implementing the `TzReadProvider` interface, which allows getting data from the blockchain

Here is an example of how to instantiate a `SaplingTransactionViewer`:

```ts
import { TezosToolkit, RpcReadAdapter } from '@tezos-x/octez.js';
import { InMemoryViewingKey, SaplingTransactionViewer } from '@tezos-x/octez.js-sapling';
import { RpcClient } from '@tezos-x/octez.js-rpc';

const readProvider = new RpcReadAdapter(new RpcClient('https://YOUR_PREFERRED_RPC_URL'));
const tezos = new TezosToolkit('https://rpc.shadownet.teztnets.com');

const saplingContract = await tezos.contract.at('KT1QgisDGyaduybmvX6ShbsUNf5JA2DH14Ek');

const inMemoryViewingKey = new InMemoryViewingKey(
    '000000000000000000977d725fc96387e8ec1e603e7ae60c6e63529fb84e36e126770e9db9899d7f2344259fd700dc80120d3c9ca65d698f6064043b048b079caa4f198aed96271740b1d6fd523d71b15cd0b3d75644afbe9abfedb6883e299165665ab692c14ca5c835c61a0e53de553a751c78fbc42d5e7eca807fd441206651c84bf88de803efba837583145a5f338b1a7af8a5f9bec4783054f9d063d365f2352f72cbced95e0a'
);

const saplingTransactionViewer = new SaplingTransactionViewer(
    inMemoryViewingKey,
    { contractAddress: saplingContract.address },
    readProvider
)
```

Refer to these sections to [retrieve the balance](https://trilitech.github.io/octez.js/pr-189/docs/26.0.0/sapling.md#how-to-retrieve-my-balance-in-the-sapling-shielded-set) and [view the transaction history](https://trilitech.github.io/octez.js/pr-189/docs/26.0.0/sapling.md#how-to-retrieve-my-transaction-history).
