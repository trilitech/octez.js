# Maps and BigMaps

Learn how to:

- Fetch data from a `Map` datatype on a Tezos Smart Contract
- Fetch data from a `BigMap` datatype on a Tezos Smart Contract
- Initialize `Map` data while originating a new contract to the Tezos Blockchain
- Use Pairs as a key to access `Map` and `BigMap` values
- Why Michelson `Map` and `BigMap` don't look like a Javascript `Map`

octez.js provides `MichelsonMap` to make it easy for developers to work with the native Michelson map datatypes. `MichelsonMap` supports initialization, get and set methods to `Maps` using primitive datatypes and pairs as keys.

Michelson offers two variants of `Maps` that are semantically the same but have different implementations and trade-offs in terms of `gas` and `storage` costs on a contract. A `Map` uses more storage but costs less gas, whereas a `BigMap` consumes less storage but has higher gas costs during the Smart Contract's execution.

- [Michelson documentation for Map][michelson_map]
- [Michelson documentation for BigMap][michelson_bigmap]

## A Contract with a single Map for storage

### Origination of the contract with an initial storage

This example builds on the Ligo Lang Taco Shop learning resources.

The storage of the contract used in the following example is a map where a key is a natural number (a `nat`), and a value is a pair composed of two values representing the quantity of stock and `tez` tokens, respectively. The contract's source code is available [here](https://ligolang.org/docs/tutorials/taco-shop/tezos-taco-shop-smart-contract/?lang=jsligo). In the example, the contract is originated with initial values using the `MichelsonMap` class' `set` method.

**contractAPI**

```js live 
// import { MichelsonMap } from '@tezos-x/octez.js';
// import { TezosToolkit } from '@tezos-x/octez.js';
// const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

const storageMap = new MichelsonMap();
storageMap.set('1', { current_stock: '10000', max_price: '50' });
storageMap.set('2', { current_stock: '120', max_price: '20' });
storageMap.set('3', { current_stock: '50', max_price: '60' });

// contractMapTacoShop variable contains the Michelson Smart Contract source code, and is not shown for brevity
try {
 const contractOriginated = await Tezos.contract
  .originate({
    code: contractMapTacoShop,
    storage: storageMap,
  });
  
    console.log(`Waiting for confirmation of origination for ${contractOriginated.contractAddress}...`);
    contract = await contractOriginated.contract();

console.log(`Origination completed.`);
} catch (error) {
 console.log(`Error: ${JSON.stringify(error, null, 2)}`) 
}
```

**walletAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';
// import { TezosToolkit } from '@tezos-x/octez.js';
// const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

const storageMap = new MichelsonMap();
storageMap.set('1', { current_stock: '10000', max_price: '50' });
storageMap.set('2', { current_stock: '120', max_price: '20' });
storageMap.set('3', { current_stock: '50', max_price: '60' });

// contractMapTacoShop variable contains the Michelson Smart Contract source code, and is not shown for brevity
try {
  const originationOp = await Tezos.wallet
    .originate({
      code: contractMapTacoShop,
      storage: storageMap,
    })
    .send();
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

The `fromLiteral` convenience method can be used instead of using `set` for each element. Here is the same `origination` operation but using `fromLiteral` to create our `MichelsonMap`.

**contractAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

try {
  const contractOriginated = await Tezos.contract
    .originate({
      code: contractMapTacoShop,
      storage: MichelsonMap.fromLiteral({
        1: { current_stock: '10000', max_price: '50' },
        2: { current_stock: '120', max_price: '20' },
        3: { current_stock: '50', max_price: '60' },
      }),
    });
  console.log(`Waiting for confirmation of origination for ${contractOriginated.contractAddress}...`);
  const contract = await contractOriginated.contract();
  console.log(`Origination completed.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

try {
  const originationOp = await Tezos.wallet
    .originate({
      code: contractMapTacoShop,
      storage: MichelsonMap.fromLiteral({
        1: { current_stock: '10000', max_price: '50' },
        2: { current_stock: '120', max_price: '20' },
        3: { current_stock: '50', max_price: '60' },
      }),
    })
    .send();
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

### Accessing the values of the map

This example loads the same type of Taco Shop contract (we created this one earlier). octez.js provides a `get` method of the `MichelsonMap` on storage of type `Map`, and in this case, we access the value stored with a key of `1`.

The example calls the Contracts `main` function of the contract using the key `1` as its parameter. Remember, we can only change contract storage by calling the function provided by the contract. The `main` function on this Smart Contract is decreasing the value of the `current_stock` associated with the key `1`. We use the `get` method of the `MichelsonMap` class to see the difference in storage after the method call.

**contractAPI**

```js live
try {
  const myContract = await Tezos.contract.at('KT1D7YgkWbWKED5aiUDbzZ8iGrbcFaTh4LzS');
  let myStorage = await myContract.storage();

  //We want to see the value of the key "1"
  let value = myStorage.get('1');
  console.log(
    `The key "1" of the map has a current_stock of ${
      value[Object.keys(value)[0]]
    } and a max_price of   ${value[Object.keys(value)[1]]}.`
  );

  //Calling the main method of the contract will modify the storage
  const op = await myContract.methodsObject.default('1').send();
  console.log(`Waiting for ${op.hash} to be confirmed...`);
  await op.confirmation(1);
  console.log(`Operation injected.`);

  //Use the get method to see the change in storage
  myStorage = await myContract.storage();
  value = myStorage.get('1');
  console.log(
    `The key "1" of the map has now a current_stock of ${
      value[Object.keys(value)[0]]
    } and a max_price of ${value[Object.keys(value)[1]]}.`
  );
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
try {
  const myContract = await Tezos.wallet.at('KT1D7YgkWbWKED5aiUDbzZ8iGrbcFaTh4LzS');
  let myStorage = await myContract.storage();

  //We want to see the value of the key "1"
  let value = myStorage.get('1');
  console.log(
    `The key "1" of the map has a current_stock of ${
      value[Object.keys(value)[0]]
    } and a max_price of   ${value[Object.keys(value)[1]]}.`
  );

  //Calling the main method of the contract will modify the storage
  const op = await myContract.methodsObject.default('1').send();
  console.log(`Waiting for ${op.opHash} to be confirmed...`);
  await op.confirmation(1);
  console.log(`Operation injected.`);

  //Use the get method to see the change in storage
  myStorage = await myContract.storage();
  value = myStorage.get('1');
  console.log(
    `The key "1" of the map has now a current_stock of ${
      value[Object.keys(value)[0]]
    } and a max_price of ${value[Object.keys(value)[1]]}.`
  );
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

## A Contract with a Map using an unannotated pair/tuple as a key

Here we have the storage of our contract defined in Michelson.

It has a `Map` with the annotated name `%theMap`. This `Map` uses a pair consisting of a natural number and an address as its key `(1, tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx)`. Its value is also a pair of values, consisting of an `int` (annotated as `%quantity`) and `mutez` (annotated as `%amount`).

```
(pair (pair (address %theAddress)
            (map %theMap (pair nat address) (pair (mutez %amount) (int %quantity))))
      (int %theNumber))
```

### Origination of the contract with Pair as Map keys

Since the key of the map has no annotations, MichelsonMap requires that we use an index value starting at `0` to initialize its elements.

**contractAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

const storageMap = new MichelsonMap();
//First entry of the map
storageMap.set(
  {
    // Pair as Key
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  { quantity: '10', amount: '100' }
);

//Second entry of the map
storageMap.set(
  {
    // Pair as Key
    0: '2', //nat
    1: 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY', //address
  },
  { quantity: '20', amount: '200' }
);

//Third entry of the map
storageMap.set(
  {
    0: '3', //nat
    1: 'tz1eY5Aqa1kXDFoiebL28emyXFoneAoVg1zh', //address
  },
  { quantity: '30', amount: '300' }
);

// contractMapPairKey variable contains the Michelson Smart Contract
try {
  const contractOriginated = await Tezos.contract
    .originate({
      code: contractMapPairKey,
      storage: {
        theAddress: 'tz1NAozDvi5e7frVq9cUaC3uXQQannemB8Jw',
        theMap: storageMap,
        theNumber: 10,
      },
    });
  console.log(`Waiting for the contract origination of ${contractOriginated.contractAddress}...`);
  const contract = await contractOriginated.contract();
  console.log(`Origination completed.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

const storageMap = new MichelsonMap();
//First entry of the map
storageMap.set(
  {
    // Pair as Key
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  { quantity: '10', amount: '100' }
);

//Second entry of the map
storageMap.set(
  {
    // Pair as Key
    0: '2', //nat
    1: 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY', //address
  },
  { quantity: '20', amount: '200' }
);

//Third entry of the map
storageMap.set(
  {
    0: '3', //nat
    1: 'tz1eY5Aqa1kXDFoiebL28emyXFoneAoVg1zh', //address
  },
  { quantity: '30', amount: '300' }
);

// contractMapPairKey variable contains the Michelson Smart Contract
try {
  const originationOp = await Tezos.wallet
    .originate({
      code: contractMapPairKey,
      storage: {
        theAddress: 'tz1NAozDvi5e7frVq9cUaC3uXQQannemB8Jw',
        theMap: storageMap,
        theNumber: 10,
      },
    })
    .send();
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

### Accessing Map values using Pairs

The `get` method of the `MichelsonMap` class accesses values of the map for a specified key.

This example accesses the map using its `theMap` annotation. If the storage does not annotate its properties, the caller must use numeric indexes instead.

Recall that this contract does not annotate the pairs of the key pair either. We use numeric indexes for this also.

**contractAPI**

```js live
try {
  const myContract = await Tezos.contract.at('KT1KP2BVkA6NeAGHuNPNTQnQBtWPvsQGRbpD');
  const myStorage = await myContract.storage();
  const value = myStorage['theMap'].get({
    0: '2', //nat
    1: 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY', //address
  });
  console.log(`Values associated with this key : amount : ${value[Object.keys(value)[0]]}, quantity :
  ${value[Object.keys(value)[1]]}`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
try {
  const myContract = await Tezos.wallet.at('KT1KP2BVkA6NeAGHuNPNTQnQBtWPvsQGRbpD');
  const myStorage = await myContract.storage();
  const value = myStorage['theMap'].get({
    0: '2', //nat
    1: 'tz1h3rQ8wBxFd8L9B3d7Jhaawu6Z568XU3xY', //address
  });
  console.log(`Values associated with this key : amount : ${value[Object.keys(value)[0]]}, quantity :
  ${value[Object.keys(value)[1]]}`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

## A Map with nested Pairs as keys

This contract schema has a key with eight nested pairs and the value of an int. This example type of key is impractical, but we offer it as an example to illustrate how to work with complex keys.

The Michelson storage schema with a map using eight pairs as a key:

```
(map (pair int
        (pair nat
            (pair string
                (pair bytes
                    (pair mutez
                        (pair bool
                            (pair key_hash
                                (pair timestamp address)))))))) int)
```

### Origination of a contract with complex keys

In this example, the contract schema does not have map annotations, which means that each value needs to have an index as a property name.

**contractAPI**

```js live
const storageMap = new MichelsonMap();
storageMap.set(
  {
    0: '1', // int
    1: '2', // nat
    2: 'test', // string
    3: 'cafe', // bytes
    4: '10', // mutez
    5: true, // bool
    6: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // key_hash
    7: '2019-09-06T15:08:29.000Z', // timestamp
    8: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // address
  },
  100
);

storageMap.set(
  {
    0: '10', // int
    1: '20', // nat
    2: 'Hello', // string
    3: 'ffff', // bytes
    4: '100', // mutez
    5: false, // bool
    6: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', // key_hash
    7: '2019-10-06T15:08:29.000Z', // timestamp
    8: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', // address
  },
  1000
);

// contractMap8pairs variable contains the Michelson Smart Contract
try {
  const contractOriginated = await Tezos.contract
    .originate({
      code: contractMap8pairs,
      storage: storageMap,
    });
  console.log(`Waiting for the contract origination of ${contractOriginated.contractAddress}...`);
  const contract = await contractOriginated.contract();
  console.log(`Origination completed.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
const storageMap = new MichelsonMap();
storageMap.set(
  {
    0: '1', // int
    1: '2', // nat
    2: 'test', // string
    3: 'cafe', // bytes
    4: '10', // mutez
    5: true, // bool
    6: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // key_hash
    7: '2019-09-06T15:08:29.000Z', // timestamp
    8: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // address
  },
  100
);

storageMap.set(
  {
    0: '10', // int
    1: '20', // nat
    2: 'Hello', // string
    3: 'ffff', // bytes
    4: '100', // mutez
    5: false, // bool
    6: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', // key_hash
    7: '2019-10-06T15:08:29.000Z', // timestamp
    8: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', // address
  },
  1000
);

// contractMap8pairs variable contains the Michelson Smart Contract
try {
  const originationOp = await Tezos.wallet
    .originate({
      code: contractMap8pairs,
      storage: storageMap,
    })
    .send();
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

### Accessing Map values with complex keys

The `get` method of the `MichelsonMap` class accesses values of the map for a specified key.

> **Reminder**
>
> ** octez.js will handle timestamps with the milliseconds as 2019-09-06T15:08:29.000Z rather than 2019-09-06T15:08:29Z which is crucial when accessing maps with complex keys **

**contractAPI**

```js live
try {
  const myContract = await Tezos.contract.at('KT1Ub38nf46cdxTQ7qohaXVHqp8HZCVDwrA4');
  const myStorage = await myContract.storage();
  const value = myStorage.get({
    0: '1', // int
    1: '2', // nat
    2: 'test', // string
    3: 'cafe', // bytes
    4: '10', // mutez
    5: true, // bool
    6: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // key_hash
    7: '2019-09-06T15:08:29.000Z', // timestamp
    8: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // address
  });
  console.log(`The value associated to this key is ${value}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
try {
  const myContract = await Tezos.wallet.at('KT1Ub38nf46cdxTQ7qohaXVHqp8HZCVDwrA4');
  const myStorage = await myContract.storage();
  const value = myStorage.get({
    0: '1', // int
    1: '2', // nat
    2: 'test', // string
    3: 'cafe', // bytes
    4: '10', // mutez
    5: true, // bool
    6: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // key_hash
    7: '2019-09-06T15:08:29.000Z', // timestamp
    8: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', // address
  });
  console.log(`The value associated to this key is ${value}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

## BigMaps

Map and BigMap are semantically the same except for everything you learned about Maps applies to working with BigMaps. The only difference is that when calling `get` on a bigMap will return a Javascript Promise, whereas get on a Map returns directly. In this example, the contract schema does not have map annotations, which means that each value needs to have an index as a property name.

### Contract storage containing a map and a bigMap

The `MichelsonMap` class also supports the `bigMap` type. The following example uses a contract containing both a map and a bigMap in its storage. Here is the Michelson definition of storage for this example:

```
(pair (big_map %thebigmap (pair nat address) int) (map %themap (pair nat address) int))
```

#### Origination of the contract with an initial storage

**contractAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

const storageMap = new MichelsonMap();
storageMap.set(
  {
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  10
);
storageMap.set(
  {
    0: '2', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  20
);

const storageBigMap = new MichelsonMap();
storageBigMap.set(
  {
    0: '10', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  },
  100
);
storageBigMap.set(
  {
    0: '20', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  },
  200
);
// contractMapBigMap variable contains the Michelson Smart Contract
try {
  const originationOp = await Tezos.contract
    .originate({
      code: contractMapBigMap,
      storage: {
        themap: storageMap,
        thebigmap: storageBigMap,
      },
    });
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
// import { MichelsonMap } from '@tezos-x/octez.js';

const storageMap = new MichelsonMap();
storageMap.set(
  {
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  10
);
storageMap.set(
  {
    0: '2', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  },
  20
);

const storageBigMap = new MichelsonMap();
storageBigMap.set(
  {
    0: '10', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  },
  100
);
storageBigMap.set(
  {
    0: '20', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  },
  200
);
// contractMapBigMap variable contains the Michelson Smart Contract
try {
  const originationOp = await Tezos.wallet
    .originate({
      code: contractMapBigMap,
      storage: {
        themap: storageMap,
        thebigmap: storageBigMap,
      },
    })
    .send();
  console.log(`Waiting for confirmation of origination...`);
  const contract = await originationOp.contract();
  console.log(`Origination completed for ${contract.address}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

#### Accessing the values of the map and the bigMap

The `get` method of the `MichelsonMap` class accesses the values of the map and values of the bigMap. The difference is that the value gets returned directly for a map while the get method on a bigMap returns a promise.

**contractAPI**

```js live
try {
  const myContract = await Tezos.contract.at('KT1A64E5xvNv7hUP1AYxkz4SRAqT9LkTWyxY');
  let myStorage = await myContract.storage();

  //When called on a map, the get method returns the value directly
  const valueMap = myStorage['themap'].get({
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  });
  console.log(`The value associated with the specified key of the map is ${valueMap}.`);

  myStorage = await myContract.storage();
  //When called on a bigMap, the get method returns a promise
  const valueBigMap = await myStorage['thebigmap'].get({
    0: '10', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  });
  console.log(`The value associated with the specified key of the bigMap is ${valueBigMap}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

**walletAPI**

```js live
try {
  const myContract = await Tezos.wallet.at('KT1A64E5xvNv7hUP1AYxkz4SRAqT9LkTWyxY');
  let myStorage = await myContract.storage();

  //When called on a map, the get method returns the value directly
  const valueMap = myStorage['themap'].get({
    0: '1', //nat
    1: 'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx', //address
  });
  console.log(`The value associated with the specified key of the map is ${valueMap}.`);

  myStorage = await myContract.storage();
  //When called on a bigMap, the get method returns a promise
  const valueBigMap = await myStorage['thebigmap'].get({
    0: '10', //nat
    1: 'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5', //address
  });
  console.log(`The value associated with the specified key of the bigMap is ${valueBigMap}.`);
} catch (error) {
  console.log(`Error: ${JSON.stringify(error, null, 2)}`);
}
```

## Local packing for big maps

By default, a call to an RPC node is used to pack data when fetching values from a big map. Big map keys need to be serialized or packed and octez.js relies on the PACK functionality of a Tezos RPC node to pack the big map keys. This may be considered inefficient as it adds a request to a remote node to fetch data.

Now, octez.js allows you to pack the required data locally to fetch values from a big map. By relying on the local pack implementation, octez.js eliminates one RPC roundtrip when fetching big map values. This feature makes fetching big map values **50% faster**.

Implementing this feature is a very easy 2 step process:

1. Importing the `MichelCodecPacker` class from `@tezos-x/octez.js`
2. Creating an instance of the `MichelCodecPacker` class and passing it to the `setPackerProvider` method of the `TezosToolkit` instance.

Here is an example:

```js
import { MichelCodecPacker } from '@tezos-x/octez.js';
const Tezos = new TezosToolkit(RPC_URL);
Tezos.setPackerProvider(new MichelCodecPacker());
```

After that, octez.js will automatically pack the keys locally when you want to fetch the values of a big map.

## Fetch multiple big map values at once

It is possible to fetch multiple big map values using octez.js with one call using the `getMultipleValues` method of the `BigMapAbstraction` class. octez.js will ensure that all fetched big maps come from the same block to ensure a consistent state.

The method takes an `array` of keys to query as a parameter and an optional block level and returns a `MichelsonMap` containing the keys and their value in a well-formatted JSON object format. The accepted types for the keys are `string`, `number` or `object` (the last one is used when the type of the keys in the big map is a Michelson `pair`).

In the following example, we will fetch 4 big map values at once. The Michelson type of the big map key is an `address` and the type of its value is a `pair` made of a `nat` and a `map`. We see in the example that the address `tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx` is not a key of the big map, so its value is set to `undefined` in the returned MichelsonMap.

**contractAPI**

```js live
// import { TezosToolkit } from '@tezos-x/octez.js';
// const Tezos = new TezosToolkit('https://rpc.shadownet.teztnets.com');

try {
  const contract = await Tezos.contract.at('KT1NbhrW7SAPGXFLM88BSTPDrPzh5zkhWas2');
  console.log('Fetching the storage of the contract...');
  const storage = await contract.storage();
  console.log('Fetching the big map values...\n');
  const values = await storage['0'].getMultipleValues([
    'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5',
    'tz1PgQt52JMirBUhhkq1eanX8hVd1Fsg71Lr',
    'tz1bwsEWCwSEXdRvnJxvegQZKeX5dj6oKEys',
    'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx',
  ]);
  values.forEach((value, key) => {
    console.log(`The value of the key ${key} is:\n${JSON.stringify(value, null, 2)}.\n`);
  });
} catch (error) {
  console.log(JSON.stringify(error));
}
```

**walletAPI**

```js live
// import { TezosToolkit } from '@tezos-x/octez.js';
// const Tezos = new TezosToolkit('https://rpc.shadownet.teztnets.com');

try {
  const contract = await Tezos.wallet.at('KT1NbhrW7SAPGXFLM88BSTPDrPzh5zkhWas2');
  console.log('Fetching the storage of the contract...');
  const storage = await contract.storage();
  console.log('Fetching the big map values...\n');
  const values = await storage['0'].getMultipleValues([
    'tz3WXYtyDUNL91qfiCJtVUX746QpNv5i5ve5',
    'tz1PgQt52JMirBUhhkq1eanX8hVd1Fsg71Lr',
    'tz1bwsEWCwSEXdRvnJxvegQZKeX5dj6oKEys',
    'tz1KqTpEZ7Yob7QbPE4Hy4Wo8fHG8LhKxZSx',
  ]);
  values.forEach((value, key) => {
    console.log(`The value of the key ${key} is:\n${JSON.stringify(value, null, 2)}.\n`);
  });
} catch (error) {
  console.log(JSON.stringify(error));
}
```

## Read big map values page by page

The methods above read values by key. When you don't know the keys, for example to list what a
big map contains, read its values one page at a time:

```js
const contract = await Tezos.contract.at('KT1...');
const storage = await contract.storage();
const bigMap = storage.ledger; // a BigMapAbstraction

const page = await bigMap.getValuesPage({ offset: 0, length: 100 });
console.log(page.values); // decoded values, at most 100
console.log(page.blockHash); // the block the page was read from

const values = await bigMap.listValues({ length: 10 }); // values only, one request
const empty = await bigMap.isEmpty(); // one request, reads at most one value
```

- A page holds **values only**. The node doesn't return the original keys, so use
  `get`/`getMultipleValues` when you need them.
- `offset` defaults to 0 and `length` to 100. `length` must be between 1 and 1000, and both must be
  safe non-negative integers, otherwise an `InvalidBigMapParameterError` is thrown before any
  request.
- `block` selects the state to read, as for the other big map reads. The default is the block the
  storage was read at, or `head`. `getValuesPage` first resolves it to an exact block hash (one
  extra request) and returns that hash as `blockHash`. `listValues` and `isEmpty` send a single
  request at the given block without resolving it: use them for one-off reads, and
  `getValuesPage` when you need several pages from the same block.
- Apart from HTTP 401 and 403 (see below), `isEmpty` doesn't convert node errors: for an unknown big map ID you get the node's 404 error,
  not `true`.
- Values are decoded with the big map's value type, like `get` does.
- These reads use optional provider methods: `getBigMapValuesPageByID`, `listBigMapValuesByID` and
  `isBigMapEmptyByID` on the storage provider, and `getBigMapValuesPage` on the read provider. The
  default providers implement them all. With a custom provider that doesn't, the methods throw
  `UnsupportedActionError`, and a malformed response is reported as an `RpcError`.
- Nodes that use the default Octez RPC ACL allow reading a big map by key, but deny listing its
  values (`GET /chains/*/blocks/*/context/big_maps/*`). When the node answers with HTTP 401 or
  403, `getValuesPage`, `listValues` and `isEmpty` reject with `BigMapValuesAccessDeniedError`,
  which carries `bigMapId`, `status`, `url` and the original `HttpResponseError` as `cause`. Use
  an RPC node whose ACL allows that endpoint, read known keys with `get()` or
  `getMultipleValues()`, or use an indexer.
- `InvalidBigMapParameterError`, `UnsupportedActionError` and `PermissionDeniedError` (the parent
  class of `BigMapValuesAccessDeniedError`) are exported by `@tezos-x/octez.js-core` and
  `@tezos-x/octez.js`, and `BigMapValuesAccessDeniedError` by `@tezos-x/octez.js`.

The raw RPC is also available: `Tezos.rpc.getBigMapValuesPage(id, { offset, length }, { block })`
returns one page of undecoded Micheline values.

### Ordering and walking through all values

The order of values is decided by the node and is **not specified**. Don't rely on it: it isn't
key order or insertion order, and it may differ between blocks. Pages are only consistent with
each other when they're read from the **same block**.

To read every value, pin the block returned by the first page and move `offset` forward until a
page comes back shorter than `length`:

```js
const length = 100;
const first = await bigMap.getValuesPage({ length });
const all = [...first.values];
let lastPage = first.values;

for (let offset = length; lastPage.length === length; offset += length) {
  lastPage = (await bigMap.getValuesPage({ offset, length, block: first.blockHash })).values;
  all.push(...lastPage);
}
```

Without `block: first.blockHash`, each page would be read at the current head, and a big map
that changes between two pages could skip or repeat values.

---

[michelson_map]: https://michelson.nomadic-labs.com/#type-big_map
[michelson_bigmap]: https://michelson.nomadic-labs.com/#type-big_map
