# Confirmation Event Stream

Every operation forged with the [Wallet API](https://trilitech.github.io/octez.js/pr-188/docs/next/wallet_API.md) has a `confirmationObservable` method that can be used to set a certain number of confirmations to wait for and to get an update every time a new confirmation is received.

For example, you can show your users the progress of an operation until its block is final: a Tezos block is final once two blocks are built on it, which is 3 confirmations (see [Operation flow](https://trilitech.github.io/octez.js/pr-188/docs/next/operation_flow.md)).

## Forging the operation
The operation is forged like any other operation you would create with octez.js. For example, if you wish to create a contract call:
```typescript
const Tezos = new TezosToolkit(RPC_URL);
const contract = await Tezos.wallet.at(contractAddress);
const op = await contract.methodsObject.entrypoint(param).send();
```

After you created the operation, you can set up the Observable.

## Setting up the Observable
The Observable is a function to which you subscribe in order to get an update every time a new block containing the applied operation is baked and thus confirmed. The function itself is wrapped in a promise that will resolve once the number of confirmations you set up has been reached:

```typescript
const entries = await new Promise((resolve, reject) => {
  const evts: {level: number, currentConfirmation: number}[] = [];

  op.confirmationObservable(3).subscribe(
    event => {
      const entry = {
        level: event.block.header.level,
        currentConfirmation: event.currentConfirmation
      };
      evts.push(entry);
    },
    () => reject(null),
    () => resolve(evts)
  );
});
```

First, we create a new promise to wrap the Observable.
Then, we declare an array to save every confirmation returned by the Observable.
Next, we set up the Observable. The operation we created earlier has a `confirmationObservable` method that takes as a parameter the number of confirmations you want to wait for and returns an object with a `subscribe` method to start waiting for confirmations. This method takes 3 arguments:
- the function to run when a confirmation is received with a parameter holding [different properties](https://octez-js.tezos.com/typedoc/classes/_tezos-x_octez.js.WalletOperation.html#confirmationobservable), for example, details about the current block or the confirmation status
- the function to run if the promise is rejected
- the function to run if the promise is resolved

In this example, we save the current block level and the confirmation status in the `evts` array.
Finally, when the Observable reaches the number of confirmations required, the wrapping promise resolves and returns the `evts` array.

>[!NOTE]
> The Observable sends one event per new head, from confirmation 1 (the block that includes the
> operation) to the number of confirmations you set, so the `evts` array has at most that many
> entries. It can have fewer: a head that the stream provider does not observe sends no event.

The Observable does not follow reorganizations. Each event has an `isInCurrentBranch()` method that
checks whether the operation is still in the chain of that event's block.

Confirmations are observed through the toolkit's stream provider. To change how often it polls
the node, or how it handles errors, see
[Choosing and configuring the stream provider](https://trilitech.github.io/octez.js/pr-188/docs/next/events.md#choosing-and-configuring-the-stream-provider).
