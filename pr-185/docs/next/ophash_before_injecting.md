# Getting the Operation Hash without Injecting

This section serves as a guide to get the operation hash without injecting it into the blockchain.

With [detached signing](https://trilitech.github.io/octez.js/pr-185/docs/next/prepare.md#detached-signing), the object returned by
`attachSignature` holds the signed operation in `signedBytes`: pass it to `encodeOpHash` the same
way to get the hash before calling `inject`.

## Getting the Operation Hash

There might come a time when you, the developer, would like to grab the operation hash without injecting it into the blockchain.

To accomplish that, we have a utility function called `encodeOpHash()` in the `@tezos-x/octez.js-utils` package. This function takes in the signed operation bytes in the form of a `string`, and outputs the operation hash of said transaction without injecting it.

### Usage example

Here is a simple example on getting the operation hash of a transaction (transfer) operation:

```js

// import { TezosToolkit } from '@tezos-x/octez.js';
// import { encodeOpHash } from '@tezos-x/octez.js-utils';
// import { LocalForger } from '@tezos-x/octez.js-local-forging';

// const Tezos = new TezosToolkit('RPC_ENDPOINT');

const preparedTransfer = await Tezos.prepare.transaction({
  amount: 1,
  to: 'tz1ZfrERcALBwmAqwonRXYVQBDT9BjNjBHJu'
});

// convert prepared operation into a forgeable object
const forgeParams = await Tezos.prepare.toForge(preparedTransfer);

// forge the transaction operation
const forger = new LocalForger();
const forgedBytes = await forger.forge(forgeParams);

// sign the transaction operation
const signedBytes = await Tezos.signer.sign(forgedBytes);

// get the operation hash using the encodeOpHash() function
const opHash = encodeOpHash(signedBytes.sbytes, new Uint8Array([3]));

```
