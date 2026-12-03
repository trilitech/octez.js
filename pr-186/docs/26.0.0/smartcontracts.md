# Smart contract interaction

octez.js allows developers to interact with Smart Contracts as if they are "Plain Old Javascript Objects."

The "Machine Language" of Tezos Smart Contracts is named [Michelson][3]. Michelson is a stack-based language that is human-readable. It's possible to author Smart-Contracts directly in Michelson. However, developers can use High-Level Languages (such as [Ligo][0] or [SmartPy][1]) to write smart contracts.

octez.js makes developing applications (dApps or traditional programs) around a Tezos Smart Contract easy. octez.js can also "originate" (create) a new Smart Contract to the Tezos Blockchain.

Michelson is a somewhat specialized language that isn't typical in Javascript or Typescript development contexts. octez.js helps to bridge the gap between the Tezos blockchain and a standard Javascript or Typescript development environment.

## octez.js's Smart Contract Abstraction

octez.js assists developers by reading the Michelson code for a given contract from the blockchain. Based on the retrieved Michelson code, octez.js generates a `contract` javascript object with methods and storage that correspond to the contract's Michelson entry points, storage definitions, and values.

## The Counter Contract

In this guide, we use a straightforward "counter" smart contract to illustrate how octez.js works.

The counter contract has two entry points named `increment` and `decrement.` octez.js uses these entrypoints to generate corresponding javascript methods available to the developer.

The counter contract's storage is a simple integer that gets increased or decreased based on the calls to the entrypoints.

### Counter Contract in JSLIGO v1.3.0

```
namespace Counter {
  type storage = int;
  type ret = [list<operation>, storage];

  // Three entrypoints

  @entry
  const increment = (delta : int, store : storage) : ret => [list([]), store + delta];

  @entry
  const decrement = (delta : int, store : storage) : ret => [list([]), store - delta];

  @entry
  const reset = (_p : unit, _s : storage) : ret => [list([]), 0];
};
```

You can view this contract and deploy it to a testnet using the [Ligo WebIDE][2]

### Counter Contract Michelson source code

```
{ parameter (or (unit %reset) (or (int %decrement) (int %increment))) ;
  storage int ;
  code { UNPAIR ;
         IF_LEFT { DROP 2 ; PUSH int 0 } { IF_LEFT { SWAP ; SUB } { ADD } } ;
         NIL operation ;
         PAIR } }
```

## Loading the contract in octez.js

To load the contract from the Tezos Blockchain, we use the `Tezos.contract.at` method.
We can inspect the contract methods and data types using the `c.parameterSchema.ExtractSignatures()` method.

The following example shows how to load the contract and view the methods on that contract.

**contractAPI**

```js live
try {
  const contract = await Tezos.contract.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');
  const methods = contract.parameterSchema.ExtractSignatures();
  console.log(JSON.stringify(methods, null, 2));
} catch (error) {
  console.log(`Error: ${error}`);
}
```

**walletAPI**

```js live wallet
try {
  const contract = await Tezos.wallet.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');
  const methods = contract.parameterSchema.ExtractSignatures();
  console.log(JSON.stringify(methods, null, 2));
} catch (error) {
  console.log(`Error: ${error}`);
}
```

The `at()` method causes octez.js to query a Tezos nodes RPC API for the contracts "script" and "entrypoints." From these two inputs, octez.js builds an ordinary JavaScript object with methods that correspond to the Smart Contracts entrypoints.

The `at` method returns a representation of the contract as a plain old javascript object. octez.js dynamically creates an `increment` and `decrement` method that the developer can call as follows:

- `contract.methodsObject.increment()`
- `contract.methodsObject.decrement()`

In Tezos, to call an entrypoint on a contract, one must send a transfer operation. In the counter contract case, the transfer value can be `0` as the contract does not expect to receive any tokens. The transfer must have the appropriate Michelson values specified as "params" to call the `increment` entrypoint.

We can inspect the transfer params produced by octez.js using the `toTransferParams()` method:

**contractAPI**

```js live
try {
  const contract = await Tezos.contract.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');
  const incrementParams = contract.methodsObject.increment(2).toTransferParams();
  console.log(JSON.stringify(incrementParams, null, 2));
} catch (error) {
  console.log(`Error: ${error}`);
}
```

**walletAPI**

```js live wallet
try {
  const contract = await Tezos.wallet.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');
  const incrementParams = contract.methodsObject.increment(2).toTransferParams();
  console.log(JSON.stringify(incrementParams, null, 2));
} catch (error) {
  console.log(`Error: ${error}`);
}
```

## Calling the Increment function

In the next example, we call the `send()` method. This example requires a different ceremony for getting a temporary key for signing.

We call the `send()` method on the `increment()` method. octez.js then forges this operation into a transfer operation (with a transfer value of zero), signs the operation with our testing key, and injects or broadcasts the operation to the Tezos RPC node.

Then we wait for the `confirmation(3)` to complete. The `3` number tells octez.js how many confirmations to wait for before resolving the promise. With `3`, the block that includes the operation has two blocks on top of it, so it is final (see [Operation flow](https://trilitech.github.io/octez.js/pr-186/docs/next/operation_flow.md)).

**contractAPI**

```js live
try {
  const contract = await Tezos.contract.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');

  console.log(`Incrementing storage value by 7...`);
  const operation = await contract.methodsObject.increment(7).send();

  console.log(`Waiting for ${operation.hash} to be confirmed...`);
  const hash = await operation.confirmation(3);

  console.log(`Operation injected: https://shadownet.tzkt.io/${hash}/operations`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live wallet
try {
  const contract = await Tezos.wallet.at('KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN');

  console.log(`Incrementing storage value by 7...`);
  const operation = await contract.methodsObject.increment(7).send();

  console.log(`Waiting for ${operation.opHash} to be confirmed...`);
  const confirmation = await operation.confirmation(3);

  console.log(`Operation injected: https://shadownet.tzkt.io/${confirmation.block.hash}/operations`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

## Calling entrypoints with `methodsObject`

> **Note**
>
> Earlier versions of octez.js also exposed a `methods` member that took the entrypoint arguments in a flattened form. It has been removed: `methodsObject` is now the only way to call entrypoints. Its object syntax is consistent with the storage parameter used when originating a contract, supports all Michelson data types (including nested options), and is the one that is maintained.

In the following example, a contract's `set_child_record` method will be called by passing the parameter in an object format. The `methodsObject` member of the `ContractAbstraction` class allows doing so. First, it is possible to obtain details about the signature of the `set_child_record` entry point by using the `getSignature` method as follow:

```js live
try {
  const contract = await Tezos.contract.at('KT1CGxKMFGxMKP6oMZAnuLjj9LmMojehAhYA');
  console.log(`List all contract methods: ${Object.keys(contract.methodsObject)}\n`);
  console.log(
    `Inspect the signature of the 'set_child_record' contract method: ${JSON.stringify(
      contract.methodsObject.set_child_record().getSignature(),
      null,
      2
    )}`
  );
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

The preceding example returns an object giving indication on how to structure the parameter when calling the`set_child_record` method. Here is an example where the `set_child_record` method is called by passing the parameter in an object format:

```js live
try {
  await importKey(Tezos, secretKey);
  const contract = await Tezos.contract.at('KT1CGxKMFGxMKP6oMZAnuLjj9LmMojehAhYA');

  const operation = await contract.methodsObject
    .set_child_record({
      address: 'tz1PgQt52JMirBUhhkq1eanX8hVd1Fsg71Lr',
      data: new MichelsonMap(),
      label: 'EEEE',
      owner: 'tz1PgQt52JMirBUhhkq1eanX8hVd1Fsg71Lr',
      parent: 'FFFF',
    })
    .send();

  console.log(`Awaiting for ${operation.hash} to be confirmed...`);
  const hash = await operation.confirmation();

  console.log(`Operation injected: https://shadownet.tzkt.io/${hash}/operations`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

[0]: https://ligolang.org/
[1]: https://smartpy.io/
[2]: https://ide.ligolang.org/local/default-project
[3]: https://octez.tezos.com/docs/active/michelson.html
