# In Memory Signer

> **Warning**
>
> **Storing private keys in memory is suitable for development workflows but risky for
> production use-cases! Use the InMemorySigner appropriately given your risk profile**
> **More information on why can be found [here](https://github.com/trilitech/octez.js/issues/1764)**

Inmemory signer is a local signer implementation that allows you to directly use a private key in your browser or your nodejs app.

This signer implementation is for development workflows.

Using the InMemorySigner for operations on mainnet where your system uses tokens of real value is discouraged.

If you require the server-side signing of operations on the mainnet, we recommend exploring the use of the Remote Signer package in conjunction with an HSM remote signer such as [Signatory][0] or [TacoInfra's Remote Signer][1].

## Usage

### Loading an unencrypted private key

If you configure octez.js this way, you will now be able to use every function that needs signing support.

```js
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

Tezos.setProvider({ signer: await InMemorySigner.fromSecretKey('your_private_key') });
```

> **Note**
>
> The operation will be signed automatically using the signer (no prompt)

The `fromSecretKey` method takes a secret that is base58 encoded as a parameter. Here are three examples with unencrypted private keys:

```js live
try {
  const theSigner = await InMemorySigner.fromSecretKey('edsk2rKA8YEExg9Zo2qNPiQnnYheF1DhqjLVmfKdxiFfu5GyGRZRnb');
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

```js live
try {
  const theSigner = await InMemorySigner.fromSecretKey('spsk2Fiz7sGP5fNMJrokp6ynTa4bcFbsRhw58FHXbNf5ProDNFJ5Xq');
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

When required, octez.js offers the `b58Encode` function allowing to encode the secret in base58. The parameters of the function are the secret, that can be a `hex string` or an `Uint8Array`, and the desired prefix. Here is an example with a `hex string`:

```js live
// import { b58Encode, PrefixV2 } from '@tezos-x/octez.js-utils';

try {
  const b58encodedSecret = b58Encode(
    '7c842c15c8b0c8fd228e6cb5302a50201f41642dd36b699003fb3c857920bc9d',
    PrefixV2.P256SecretKey
  );
  console.log(
    `The secret is encoded in base58 and the prefix "p2sk" is added to it: ${b58encodedSecret}.`
  );

  const theSigner = await InMemorySigner.fromSecretKey(b58encodedSecret);
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

### Loading an encrypted private key with a passphrase

If your private key is encrypted, you can specify a passphrase to decrypt it. Doing so will automatically decrypt the key and allow you to use the signer to sign transactions.

```js
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');
Tezos.setProvider({
  signer: await InMemorySigner.fromSecretKey('your_private_key', 'your_passphrase'),
});
```

Here are three examples with encrypted private keys where the passphrase used is `test`:

```js live
try {
  const theSigner = await InMemorySigner.fromSecretKey(
    'edesk1GXwWmGjXiLHBKxGBxwmNvG21vKBh6FBxc4CyJ8adQQE2avP5vBB57ZUZ93Anm7i4k8RmsHaPzVAvpnHkFF',
    'test'
  );
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

```js live
try {
  const theSigner = await InMemorySigner.fromSecretKey(
    'spesk24UQkAiJk8X6AufNtRv1WWPp2BAssEgmijCTQPMgUXweSKPmLdbyAjPmCG1pR2dC9P5UZZVeZcb7zVodUHZ',
    'test'
  );
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

```js live
try {
  const theSigner = await InMemorySigner.fromSecretKey(
    'p2esk28hoUE2J88QNFj2aDX2pjzL7wcVh2g8tkEwtWWguby9M3FHUgSbzvF2Sd7wQ4Kd8crFwvto6gF3otcBuo4T',
    'test'
  );
  Tezos.setProvider({ signer: theSigner });
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}.`);
} catch (error) {
  console.log(`Error: ${error} ${JSON.stringify(error, null, 2)}`);
}
```

### Loading an ML-DSA-44 (tz5) private key

`InMemorySigner.fromSecretKey` also accepts the post-quantum ML-DSA-44 keys produced by Octez: `mdsk` secret keys, and `mdesk` encrypted secret keys together with their passphrase. The signer then exposes the corresponding `mdpk` public key and `tz5` address.

```js
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

// Unencrypted key
Tezos.setProvider({ signer: await InMemorySigner.fromSecretKey('your_mdsk_secret_key') });

// Encrypted key
Tezos.setProvider({
  signer: await InMemorySigner.fromSecretKey('your_mdesk_encrypted_key', 'your_passphrase'),
});

console.log(await Tezos.signer.publicKeyHash()); // tz5...
```

Things to know when using ML-DSA-44 keys:

- Keys cannot be generated from a mnemonic, and HD derivation does not support ML-DSA: load an existing `mdsk` or `mdesk` key.
- For this scheme, both `sig` and `prefixSig` of the sign result use the `mdsig` prefix. `sbytes` includes the `ff04` marker followed by the full 2420-byte signature. Watermarks follow the existing signer API.
- The proof of possession used when revealing a key remains specific to BLS keys.
- Sending operations from a `tz5` account requires a protocol where `tz5_account_enable` is turned on. The support has been validated against an isolated Octez 25.2 Ushuaia sandbox (see the [local conformance suite](https://github.com/trilitech/octez.js/blob/master/integration-tests/tz5/README.md)); it does not imply that tz5 accounts are enabled on mainnet.

### Loading a mnemonic

The `fromMnemonic` method takes the mnemonic, password, derivationPath, and curve as parameters. Here is an example of an instantiation of an `InMemorySigner.fromMnemonic`

derivation path MUST start with "44'/1729'/"

With ed25519 default derivation path (Reminder Must be hardened with either h or ')

```js live
// ed25519 must have all hardened paths
// using all default values password = '' curve = 'ed25519' and derivationPath "44'/1729'/0'/0'"
try {
  const params = {
    mnemonic: 'author crumble medal dose ribbon permit ankle sport final hood shadow vessel horn hawk enter zebra prefer devote captain during fly found despair business'
  };

  const signer = InMemorySigner.fromMnemonic(params);
  Tezos.setSignerProvider(signer);
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}`);
} catch (error) {
  console.log(error);
}
```

With a non-default derivation path non-hardened with a tz2 address

```js live
try {
  const params = {
    mnemonic: 'author crumble medal dose ribbon permit ankle sport final hood shadow vessel horn hawk enter zebra prefer devote captain during fly found despair business',
    password: '',
    derivationPath: '44h/1729h/1/0', // h or ' specify hardened derivation path
    curve: 'secp256k1'
  };

  const signer = InMemorySigner.fromMnemonic(params);
  Tezos.setSignerProvider(signer);
  const publicKeyHash = await Tezos.signer.publicKeyHash();
  console.log(`The public key hash associated is: ${publicKeyHash}`);
} catch (error) {
  console.log(error);
}
```

### Mnemonic helpers

`@tezos-x/octez.js-signer` also exports helpers to work with mnemonics without creating a
signer. For example, you can generate a phrase for a new wallet, or show the address of an
account before the user picks it:

```js
import {
  generateMnemonic,
  mnemonicToEntropy,
  entropyToMnemonic,
  deriveKeyFromMnemonic,
} from '@tezos-x/octez.js-signer';

const mnemonic = generateMnemonic(); // 12 words; generateMnemonic(256) gives 24
const entropy = mnemonicToEntropy(mnemonic); // Uint8Array
const sameMnemonic = entropyToMnemonic(entropy); // also accepts unprefixed hex

const account = deriveKeyFromMnemonic({
  mnemonic,
  derivationPath: "44'/1729'/1'/0'", // second account
  curve: 'ed25519',
});
console.log(account.publicKeyHash); // tz1...
```

- All helpers use the English BIP39 wordlist. `generateMnemonic` takes the entropy size in bits
  (128, 160, 192, 224 or 256; default 128) and uses a secure random source.
- `entropyToMnemonic` accepts 16, 20, 24, 28 or 32 bytes, as a `Uint8Array` or as an unprefixed,
  even-length hexadecimal string. Leading zeros count.
  Any `Uint8Array` works, including a Node.js `Buffer` or a `subarray` view: only the bytes in
  that view are used, and the input isn't modified. Plain number arrays and other typed arrays
  (such as `Uint16Array`) are rejected.
- An invalid phrase throws `InvalidMnemonicError`. The error never contains the phrase, so it is
  safe to log.
- `deriveKeyFromMnemonic` takes the same options as `InMemorySigner.fromMnemonic`, with the same
  defaults (no password, path `44'/1729'/0'/0'`, `ed25519`). It works for `ed25519`,
  `secp256k1` and `p256`; BLS and ML-DSA mnemonic derivation are not supported. It is synchronous and returns `publicKey`, `publicKeyHash` and
  `secretKey`.

> **Warning**
>
> The `secretKey` returned by `deriveKeyFromMnemonic` is not encrypted (for Ed25519, it is the
> expanded form also returned by `InMemorySigner.secretKey()`). Don't log, store or send it. Use
> `publicKeyHash` and `publicKey` for previews.

### BLS proofs for a native multisig account

A BLS (tz4) [native multisig account](https://octez.tezos.com/docs/active/native_multisig.html) is controlled by an aggregate key built from several member
keys. Setting one up needs proofs of possession in two stages, and `InMemorySigner` produces both.

**Stage 1: each member proves its own key.** `provePossession()` signs the member's own public
key. The node checks each proof while aggregating the member keys:

```js
// one InMemorySigner per member, each with a tz4 (BLsk...) key
const members = await Promise.all(
  signers.map(async (signer) => ({
    public_key: await signer.publicKey(),
    proof: (await signer.provePossession()).prefixSig,
  }))
);
const aggregate = await Tezos.rpc.aggregatePublicKeys(members);
// { public_key: 'BLpk...', public_key_hash: 'tz4...' }, or null if a proof is invalid
```

**Stage 2: each member proves the aggregate key.** Pass the aggregate public key to
`provePossession` so the member signs that key instead of its own. The node then combines these
proofs into the proof for the aggregate account:

```js
const proofs = await Promise.all(
  signers.map(async (signer) => (await signer.provePossession(aggregate.public_key)).prefixSig)
);
const aggregateProof = await Tezos.rpc.aggregateProofs({
  public_key: aggregate.public_key,
  proofs,
});
// 'BLsig...', or null if the proofs don't combine
```

- The stage-1 proofs can't be combined into the aggregate proof, because each one signs a
  different key. Combining them returns `null`.
- `provePossession(publicKey)` rejects anything that isn't a valid BLS public key with an
  `InvalidPublicKeyError`.
- `aggregatePublicKeys` and `aggregateProofs` are RPC client methods. See
  [BLS helpers](https://trilitech.github.io/octez.js/pr-182/docs/next/rpc_package.md#bls-helpers) for the other BLS calls and for custom RPC
  clients.

### Using a testnet faucet key

~~To load a faucet key (available from https://faucet.tzalpha.net/) for working a public testnet use the `importKey` function.~~

> **Note**
>
> Since August 2022, the JSON faucets we used to import with the `importKey` function are no longer available. You can use the following link to fund an address on the different testnets: https://teztnets.com/.

### A simple factory multiple keys/wallets

If you require to sign operations with many different keys, then implementing a factory function can be useful.
The `signerFactory` function example creates a new Tezos instance. Use the Tezos instance for signing, and discard it when complete.

```js
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { TezosToolkit } from '@tezos-x/octez.js';

const signerFactory = async (rpcUrl: string, pk: string) => {
  const Tezos = new TezosToolkit(rpcUrl);
  await Tezos.setProvider({ signer: await InMemorySigner.fromSecretKey(pk) });
  return Tezos;
};

const bob = await signerFactory('bobs_secret_key');
const alice = await signerFactory('alice_secret_key');
```

[0]: https://signatory.io
[1]: https://github.com/tacoinfra/remote-signer
