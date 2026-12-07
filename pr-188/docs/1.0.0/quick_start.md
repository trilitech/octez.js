# Quick Start

## Installing octez.js Using npm

> If you just want to get started quickly with a new project, you can use our boilerplate [Vue](https://github.com/trilitech/octez.js-vue-template) or [React](https://github.com/trilitech/octez.js-react-template) templates.

This quick start guide and subsequent documentation assumes the following:
- You have npm installed
- You have an npm project already created
- You have an understanding of async/await patterns in JavaScript
- You have access to a Tezos wallet (Temple, Kukai, etc.)

```bash
npm install @tezos-x/octez.js
```

## Importing the Library

A `TezosToolkit` is the core of your octez.js setup. The constructor of the `TezosToolkit` class takes an RPC URL as a parameter. It can be a string or a [RpcClient](https://trilitech.github.io/octez.js/pr-188/docs/1.0.0/rpc_package.md) object. A list of well-known public RPC nodes can be found [here](https://trilitech.github.io/octez.js/pr-188/docs/1.0.0/rpc_nodes.md).

```js
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');
```

In a simple app, you will likely only want to create one instance of the Tezos Toolkit. That said, in some cases it can be useful to make more than one instance of octez.js, perhaps if you wanted to communicate with two different RPC nodes or offer other Signing options. 

You can use multiple instances to use with different providers or configurations per instance.

We recommend creating your `TezosToolkit` instances in one place and then distributing them around your project with some sort of state management. The examples in this documentation will assume you have a `TezosToolkit` available via a `Tezos` variable.

## Configuring the Signer

octez.js's Contract API supports multiple different signers. There is no default signer configured, and a signer is required if you intend to inject operations into the Tezos blockchain.

You can set which signer you wish to use with `Tezos.setProvider({})`. The example below sets the signer to a remote signer.

```js
import { TezosToolkit } from '@tezos-x/octez.js';
import { RemoteSigner } from '@tezos-x/octez.js-remote-signer';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

Tezos.setProvider({
  signer: new RemoteSigner(pkh, rootUrl, { headers: requestHeaders });,
});
```

Alternatively, you can use a `WalletProvider` to interact with a wallet. Please refer to the [Wallet API](https://trilitech.github.io/octez.js/pr-188/docs/1.0.0/wallet_API.md) documentation for more information.

### Using the InMemorySigner and Importing a Key

The `InMemorySigner` package is useful for development and testing. It's an easy way to get started with Tezos when you don't need to interact with a user's wallet.

The `InMemorySigner` will import your private key into memory and sign operations using this key.

> [!DANGER]
> The `InMemorySigner` is only suitable for testing and development, and saves private keys in memory. When working in production environments with real value tokens, we **strongly** recommend that you use a RemoteSigner that an HSM backs or use the Wallet API.

```js
import { TezosToolkit } from '@tezos-x/octez.js';
import { InMemorySigner, importKey } from '@tezos-x/octez.js-signer';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

Tezos.setProvider({
  signer: new InMemorySigner('YOUR_PRIVATE_KEY'),
});
```

## Examples

> [!TIP]
> It's good practice to handle errors with try/catch blocks. This allows you to provide feedback to your users in the event something goes wrong.

### Get the current Tezos spendable balance for an address

```js live
try {
  // No signer is required as we're not injecting any data into the blockchain.
  const balance = await Tezos.tz.getBalance('tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY');
  console.log(`${balance.toNumber() / 1000000} ꜩ`); // We divide by 1000000 to convert from mutez to tez
} catch (error) {
  console.log(JSON.stringify(error));
}
```

The following link can be used to fund an address on the various testnets: https://teztnets.com/.

### Transfer Tez between addresses

The transfer operation requires a configured signer, as it involves injecting data into the blockchain. 

In the examples below, we pass in our `to` address and `amount` of Tez to transfer and keep the result in a `operation` variable. We can then use the `confirmation()` method on that operation to ensure the data is injected into the blockchain. This returns a hash which we can then use to find our operation on block explorers, which while not strictly required is useful feedback for your users.

**contractAPI**

In this example, we will use the InMemorySigner for demonstration purposes. You should only use this signer for testing and development purposes.

```js live
const amount = 2;
const address = 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY';

console.log(`Transfering ${amount} ꜩ to ${address}...`);

try {
  const operation = await Tezos.contract.transfer({ to: address, amount: amount })

  console.log(`Waiting for ${operation.hash} to be confirmed...`);
  const hash = await operation.confirmation(1)

  console.log(`Operation injected: https://shadownet.tzkt.io/${hash}/operations`)
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

Transferring with the wallet API is very similar but with a few key differences, namely:

- We use `Tezos.wallet` instead of `Tezos.contract`
- We have to add `.send()` at the end of the transfer request
- The operation hash is found in `operation.opHash` instead of `operation.hash`
- The confirmed hash can be found at `confirmation.block.hash` instead of the root object.

```js live wallet
const amount = 2;
const address = 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY';

console.log(`Transfering ${amount} ꜩ to ${address}...`);

try {
  const operation = await Tezos.wallet.transfer({ to: address, amount: amount }).send();

  console.log(`Waiting for ${operation.opHash} to be confirmed...`);
  const confirmation = await operation.confirmation(1);  

  console.log(`Operation injected: https://shadownet.tzkt.io/${confirmation.block.hash}/operations`)
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

### Interact with a smart contract

Calling smart contract operations requires a configured signer, as it involves modifying data on the blockchain.

Details about the smart contract used in this example can be found on tzkt.io [here](https://shadownet.tzkt.io/KT1R7X47cubgJzgbGERdDarhgKHFGZotsjTU/operations/). To learn more about writing smart contracts, see [SmartPy](https://smartpy.io/) or [Ligo](https://ligolang.org/).

**contractAPI**

```js live
try {
  const contract = await Tezos.contract.at('KT1R7X47cubgJzgbGERdDarhgKHFGZotsjTU');

  console.log(`Incrementing storage value by 7...`);
  const operation = await contract.methodsObject.increment(7).send();

  console.log(`Waiting for ${operation.hash} to be confirmed...`);
  const hash = await operation.confirmation(1);

  console.log(`Operation injected: https://shadownet.tzkt.io/${hash}/operations`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

Interacting with contracts using with the wallet API is very similar but with a few key differences, namely:

- We use `Tezos.wallet` instead of `Tezos.contract`
- The operation hash is found in `operation.opHash` instead of `operation.hash`
- The confirmed hash can be found at `confirmation.block.hash` instead of the root object.

```js live wallet
try {
  const contract = await Tezos.wallet.at('KT1R7X47cubgJzgbGERdDarhgKHFGZotsjTU');

  console.log(`Incrementing storage value by 7...`);
  const operation = await contract.methodsObject.increment(7).send();

  console.log(`Waiting for ${operation.opHash} to be confirmed...`);
  const confirmation = await operation.confirmation(1);

  console.log(`Operation injected: https://shadownet.tzkt.io/${confirmation.block.hash}/operations`); 
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```
