# octez.js Utils

## Description
The `@tezos-x/octez.js-utils` package provides developers with utility functions in octez.js.

You can find a full list of available utility functions in octez.js [here](https://octez-js.tezos.com/typedoc/modules/_tezos-x_octez.js-utils.html)

## Usage Example
To use the functions, simply import the function you need as such:

```js
import { getPkhfromPk, b58Encode, b58DecodeAndCheckPrefix } from '@tezos-x/octez.js-utils';

const publicKeyHash = getPkhfromPk('edpk...');
const encoded = b58Encode('03...', PrefixV2.Ed25519Signature);
const [buffer, prefix] = b58DecodeAndCheckPrefix('edsig...', [PrefixV2.Ed25519Signature])
const payload = b58DecodeAndCheckPrefix('tz1...', [PrefixV2.Ed25519PublicKeyHash], true)
const length = payloadLength[PrefixV2.Ed25519PublicKeyHash]
```

## Using Validation Functions from `@tezos-x/octez.js-utils`

octez.js provides functions that allow us to see if an address, a chain, a key hash, a contract address, a public key, or a signature is valid. Note that these validations do not rely on a node but are done based on checksums. Thus, they allow us to check if a value is valid and not if it exists on a chain. The `ValidationResult` returned by these functions is an enum that can take the following values:

```
0 = NO_PREFIX_MATCHED,
1 = INVALID_CHECKSUM,
2 = INVALID_LENGTH,
3 = VALID,
4 = PREFIX_NOT_ALLOWED,
5 = INVALID_ENCODING,
6 = OTHER,
```

### Validate an address

#### The `validateAddress` function

This function can be used to validate user account addresses (tz1, tz2, tz3) and contract addresses (KT1).

In the following example, the function is first called with a valid public key hash (pkh). It is then called with the same pkh where one character differs (e.g. 'p' instead of 'P'), which results in an invalid checksum.

```js
import { validateAddress } from '@tezos-x/octez.js-utils';

//valid
const pkh = 'tz1L9r8mWmRPndRhuvMCWESLGSVeFzQ9NAWx';
const validation = validateAddress(pkh);
console.log(`Calling the validateAddress function with ${pkh} returns ${validation}.`);

//invalid checksum
const invalidPkh = 'tz1L9r8mWmRpndRhuvMCWESLGSVeFzQ9NAWx';
const invalidValidation = validateAddress(invalidPkh);
console.log(`Calling the validateAddress function with ${invalidPkh} returns ${invalidValidation}.`);
```

#### The `validateKeyHash` function

This function is used to validate user account addresses (tz1, tz2, tz3).

Here is a valid example with a pkh and an invalid one where the prefix is missing :

```js
import { validateKeyHash } from '@tezos-x/octez.js-utils';

//valid
const keyHash = 'tz1L9r8mWmRPndRhuvMCWESLGSVeFzQ9NAWx';
const validation = validateKeyHash(keyHash);
console.log(`Calling the validateKeyHash function with ${keyHash} returns ${validation}.`);

//invalid prefix
const keyHashWithoutPrefix = 'L9r8mWmRPndRhuvMCWESLGSVeFzQ9NAWx';
const invalidValidation = validateKeyHash(keyHashWithoutPrefix);
console.log(`Calling the validateKeyHash function with ${keyHash} returns ${invalidValidation}.`);
```

#### The `validateContractAddress` function

This function is used to validate contract addresses (KT1).

Here is a valid example with the address of an existing contract :

```js
import { validateContractAddress } from '@tezos-x/octez.js-utils';

//valid
const contractAddress = 'KT1J34ANCFtpnFX26djxvQRNytgKh6UJrCTN';
const validation = validateContractAddress(contractAddress);
console.log(`Calling the validateContractAddress function with ${contractAddress} returns ${validation}.`);
```

### Validate a chain

The `validateChain` function is used to validate a chain id.

The following example shows a valid result when using the mainnet chain id and an invalid result if the prefix is missing :

```js
import { validateChain } from '@tezos-x/octez.js-utils';

//valid
const chainId = 'NetXdQprcVkpaWU';
const validation = validateChain(chainId);
console.log(`Calling the validateChain function with ${chainId} returns ${validation}.`);

//invalid prefix
const chainIdWithoutPrefix = 'XdQprcVkpaWU';
const invalidValidation = validateChain(chainIdWithoutPrefix);
console.log(`Calling the validateChain function with ${chainIdWithoutPrefix} returns ${invalidValidation}.`);
```

### Validate a public key

The `validatePublicKey` is used to check if a public key is valid.

```js
import { validatePublicKey } from '@tezos-x/octez.js-utils';

//valid
const publicKey = 'edpkvS5QFv7KRGfa3b87gg9DBpxSm3NpSwnjhUjNBQrRUUR66F7C9g';
const validation = validatePublicKey(publicKey);
console.log(`Calling the validatePublicKey function with ${publicKey} returns ${validation}.`);

//invalid prefix
const value = 'tz1L9r8mWmRPndRhuvMCWESLGSVeFzQ9NAWx';
const invalidValidation = validatePublicKey(value);
console.log(`Calling the validatePublicKey function with ${value} returns ${invalidValidation}.`);
```

### Validate a signature

The `validateSignature` function is used to check if a signature is valid.

```js
import { validateSignature } from '@tezos-x/octez.js-utils';

//valid
const signature = 'edsigtkpiSSschcaCt9pUVrpNPf7TTcgvgDEDD6NCEHMy8NNQJCGnMfLZzYoQj74yLjo9wx6MPVV29CvVzgi7qEcEUok3k7AuMg';
const validation = validateSignature(signature);
console.log(`Calling the validateSignature function with ${signature} returns ${validation}.`);

//invalid checksum
const invalidSignature = 'edsigtkpiSSschcaCt9pUVrpNPf7TTcgvgDEDD6NCEHMy8NNQJCGnMfLZzYoQj74yLjo9wx6MPVV29CvVzgi7qEcEUok3k7AuM';
const invalidValidation = validateSignature(invalidSignature);
console.log(`Calling the validateSignature function with ${invalidSignature} returns ${invalidValidation}.`);
```

### Validate a Block Hash

The `validateBlock` function is used to check whether a block hash is valid.

```js
import { validateBlock } from '@tezos-x/octez.js-utils';

//valid
const block ='BLJjnzaPtSsxykZ9pLTFLSfsKuiN3z7SjSPDPWwbE4Q68u5EpBw';
const validation = validateBlock(block);
console.log(`Calling the validateBlock function with ${block} returns ${validation}.`);

//invalid checksum
const invalidBlock ='BMEdgRZbJJrtByoA5Jyuvy8mzp8mefbcrno82nQCAEbBCUhog';
const invalidValidation = validateBlock(invalidBlock);
console.log(`Calling the validateBlock function with ${invalidBlock} returns ${invalidValidation}.`);
```
### Validate an Operation Hash

The `validateOperation` function is used to check whether an operation hash is valid.

```js
import { validateOperation } from '@tezos-x/octez.js-utils';

//valid
const operation ='ood2Y1FLHH9izvYghVcDGGAkvJFo1CgSEjPfWvGsaz3qypCmeUj';
const validation = validateOperation(operation);
console.log(`Calling the validateOperation function with ${operation} returns ${validation}.`);

//invalid checksum
const invalidOperation ='ont3n75kMA2xeoTdxkGM23h5XhWgyP51WEznc4zCDtGNz1TWSz';
const invalidValidation = validateOperation(invalidOperation);
console.log(`Calling the validateOperation function with ${invalidOperation} returns ${invalidValidation}.`);
```
### Validate a Protocol Hash

The `validateProtocol` function is used to check whether a protocol hash is valid.

```js
import { validateProtocol } from '@tezos-x/octez.js-utils';

//valid
const protocol ='PtHangz2aRngywmSRGGvrcTyMbbdpWdpFKuS4uMWxg2RaH9i1qx';
const validation = validateProtocol(protocol);
console.log(`Calling the validateProtocol function with ${protocol} returns ${validation}.`);

//invalid checksum
const invalidProtocol ='PsBABY5HQTSkA4297zNHfsZNKtxULfL18y95b3m53QJiXGmrbU';
const invalidValidation = validateProtocol(invalidProtocol);
console.log(`Calling the validateProtocol function with ${invalidProtocol} returns ${invalidValidation}.`);
```

### Boolean checks for user input

To check wallet input such as a text field, use the boolean helpers. They accept any value and
return `true` or `false`, so you don't need to compare against `ValidationResult`:

```js
import {
  isValidAddress,
  isValidContractAddress,
  isValidPublicKey,
  isValidOperationHash,
  getPublicKeyHashFromPublicKey,
} from '@tezos-x/octez.js-utils';

isValidAddress('tz1L9r8mWmRPndRhuvMCWESLGSVeFzQ9NAWx'); // true
isValidAddress(42); // false: not a string
isValidContractAddress('KT1...%entrypoint'); // false: the suffix is not accepted
```

- `isValidAddress`, `isValidContractAddress`, `isValidPublicKey` and `isValidOperationHash` return
  `false` for anything that isn't a string. For strings they apply the same rules as
  `validateAddress`, `validateContractAddress`, `validatePublicKey` and `validateOperation`.
- Like `validateAddress`, `isValidAddress` ignores everything after the first `%`.
  `isValidContractAddress` checks the whole value and rejects such a suffix.
- When you need the reason for a rejection, use the `validate…` functions above instead.
- In TypeScript, they are type guards (`value is string`): after a successful check, an `unknown`
  value is narrowed to `string`. On a value already typed `string`, the failing branch is
  narrowed to `never`, so code there that still uses the value doesn't compile:

  ```ts
  function preview(input: string) {
    if (!isValidAddress(input)) {
      return `Invalid address: ${input.trim()}`; // error: Property 'trim' does not exist on type 'never'
    }
    // ...
  }
  ```

  Keep the original value in another variable, or use `validateAddress`, if you need it there.

`getPublicKeyHashFromPublicKey(publicKey)` returns the address (`tz1`, `tz2`, `tz3`, `tz4` or
`tz5`) of an Ed25519, secp256k1, P-256, BLS12-381 or ML-DSA-44 public key. It is an alias of
`getPkhfromPk` with a more descriptive name, and throws the same errors for invalid input.

## Tezos X cross-runtime address aliases

On Tezos X, every address of the Michelson runtime has a deterministic alias in the EVM runtime, and vice versa. `getEthereumAlias` computes the EVM alias of a user account (tz1–tz5) or contract (KT1) address, and `getTezosAlias` computes the KT1 alias of an Ethereum address. Both are computed offline and throw an `InvalidAddressError` on malformed input.

The EVM alias of a tz1, tz2 or tz3 address is recoverable: it is the `CREATE2` address of a rescue account bound to the Tezos public key hash, so it is the same on every EVM chain. If funds are sent to it by mistake on another EVM chain, the owner can recover them by signing with their Tezos key. On Tezos X, it is the address of the EVM contract already forwarding tez to the Tezos address. The EVM alias of any other address (tz4, tz5, KT1) is a hash of the Tezos address.

```js
import { getEthereumAlias, getTezosAlias } from '@tezos-x/octez.js-utils';

const ethereumAlias = getEthereumAlias('tz1aAdmy1MiGhnRkw8RWS6xbUpTuSRh3ZB4y');
console.log(ethereumAlias); // 0xcdb4d002582717fa10060665ec598ac68590072a

// An EVM account, unrelated to the tz1 address above
const tezosAlias = getTezosAlias('0xdeAD000000000000000042000000000000000000');
console.log(tezosAlias); // KT1Ezy5yhhzsnamZDAQo4x1U9d6LDjmcsAJW
```

The two functions are not the inverse of each other: `getTezosAlias` gives the alias of an EVM address, not
the Tezos address an EVM alias was computed from. For example,
`getTezosAlias('0xcdb4d002582717fa10060665ec598ac68590072a')` is a KT1 address, not
`tz1aAdmy1MiGhnRkw8RWS6xbUpTuSRh3ZB4y`.

## Tezos X cross-runtime operation hashes

When an operation of one Tezos X runtime calls into the other one, deposits included, the kernel mirrors it in the other runtime with a synthetic operation. That operation has no signature to hash, so the kernel derives its hash from the hash of the originating one:

- `getEthereumTransactionHash` takes the hash of a Michelson operation (`o…`) and returns the hash of the Ethereum transaction that mirrors it in the EVM runtime: `keccak256("evm" || operation hash)`. This is the hash under which the EVM node serves the transaction, for example with `eth_getTransactionByHash`.
- `getTezosOperationHash` takes the hash of an Ethereum transaction (32 bytes in hex, with or without `0x`) and returns the hash of the Michelson operation that mirrors it in the Michelson runtime: `blake2b256("michelson" || transaction hash)`, in base58. This is the hash under which the Tezos RPC serves the operation.

```js
import { getEthereumTransactionHash, getTezosOperationHash } from '@tezos-x/octez.js-utils';

// Hash of the Ethereum transaction mirroring a Michelson operation
getEthereumTransactionHash('onef1shcAkeuHdHJGckAYjbuzZSg4ZGPMyGxrc1L5RadvNJNNmM');
// '0x5e0287136dd2a96e55aad495edcc329afc57df76e896e29c42e1f80d9da7deb4'

// Hash of the Michelson operation mirroring an Ethereum transaction
getTezosOperationHash('0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20');
// 'oon3NRVSUVJUDwBSfeMcXYFVU1GgFghM4ciDQsP8kuvpGrmj4kG'
```

These inputs are the kernel's own test vector: the parent hash is the 32 bytes `0x01` to `0x20`, written as an operation hash in the first call and as a transaction hash in the second.

Both are computed offline, without any request to a node. `getEthereumTransactionHash` throws a `ParameterValidationError` on anything but an operation hash, and `getTezosOperationHash` throws an `InvalidHexStringError` on anything but a 32-byte hex string.

The derivation follows the kernel's `tezosx-journal`: the tests of `@tezos-x/octez.js-utils` check both functions against the kernel's golden vectors, and against vectors computed independently with other tools.

# Verification of a signature

octez.js provides a function named `verifySignature` that allows verifying signatures of payloads. The function takes a message, a public key, and a signature as parameters and returns a boolean indicating if the signature matches.

Here is an example of a successful verification:

```js
import { verifySignature } from '@tezos-x/octez.js-utils';

const message = '03d0c10e3ed11d7c6e3357f6ef335bab9e8f2bd54d0ce20c482e241191a6e4b8ce6c01be917311d9ac46959750e405d57e268e2ed9e174a80794fbd504e12a4a000141eb3781afed2f69679ff2bbe1c5375950b0e40d00ff000000005e05050505050507070100000024747a32526773486e74516b72794670707352466261313652546656503539684b72654a4d07070100000024747a315a6672455263414c42776d4171776f6e525859565142445439426a4e6a42484a750001';
const pk = 'sppk7c7hkPj47yjYFEHX85q46sFJGw6RBrqoVSHwAJAT4e14KJwzoey';
const sig = 'spsig1cdLkp1RLgUHAp13aRFkZ6MQDPp7xCnjAExGL3MBSdMDmT6JgQSX8cufyDgJRM3sinFtiCzLbsyP6d365EHoNevxhT47nx'

const isValid = verifySignature(message, pk, sig);
console.log(isValid);
```
