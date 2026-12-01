# octez.js high-level functions

*TypeDoc style documentation is available on-line [here](https://octez-js.tezos.com/typedoc/)*

The `@tezos-x/octez.js` package contains higher-level functionality that builds upon the other packages in the Tezos Typescript Library Suite.

## CDN Bundle

```html
<script src="https://unpkg.com/@tezos-x/octez.js@25.1.0-rc.0/dist/octez.min.js"
crossorigin="anonymous" integrity="sha256-NUkp67D3iRnhpCAzl1+u1q6GGRPNkj296xCaByLmKEE= sha384-IMrJCuHydKrKL8gFz8T+xJcC5EAVg+7Omx/wuSR1mINYS3NFaaqpCUfPMDubZxkd sha512-OFJtHXKNNoKQMmpic4VWFfj8OxhEXh/QBazH150Fe805C5qKJBrFZFx6YR9okxZEx9iwebwY4c0Gt2he+XgBVA=="></script>
```

## General Information

The `TezosToolkit` is a facade class that surfaces all of the library's capability and allows its configuration through different providers.

## Install

```
npm i --save @tezos-x/octez.js
```


## Minimal configuration
### TezosToolkit instantiation

The `TezosToolkit` constructor takes at least an RPC URL as a parameter. When instantiating the toolkit with a URL, a default instance of `RpcClient` is created. The `RpcClient` class is used to interact with the Tezos network.

```ts
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');
```

It is also possible to instantiate the `TezosToolkit` with a class that implements the `RpcClientInterface`. See the `RpcClientCache` from the `@tezos-x/octez.js-rpc` package as an example that provides caching functionality.

### Choosing between the contract or the wallet APIs

In most cases, you want to use the Wallet API when you give the users of your dapp the freedom to choose the wallet of their choice to interact with. The Contract API is more suited for back-end applications and forging/signing offline (for example, using the inMemorySigner). You would also use the Contract API to build a wallet.

**Configure a signer to use the Contract API**

Sending operations using the Contract API requires a signer to be configured. octez.js provides different signer implementations (e.g. see the `octez.js/remote-signer`, `octez.js/signer` and `octez.js/legder-signer`). Here is an example using the `InMemorySigner`:

```js
import { InMemorySigner } from '@tezos-x/octez.js-signer';
import { TezosToolkit } from '@tezos-x/octez.js';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

Tezos.setProvider({ signer: await InMemorySigner.fromSecretKey('edsk...') });

// Using the contract API, the follwing operation is signed using the configured signer:
await Tezos.contract.transfer({ to: publicKeyHash, amount: 2 });
```

**Configure a wallet to use the Wallet API**

Sending operations using the Wallet API requires a wallet to be configured. The Wallet API supports TZIP-10 wallets through the `BeaconWallet` of `@tezos-x/octez.js-dapp-wallet`. Pass the target `network` when you create the `BeaconWallet`, install it with `setWalletProvider`, and call `requestPermissions()`. When the user switches account in the wallet, read the new account with `Tezos.wallet.pkh({ forceRefetch: true })`:

```ts
import { TezosToolkit } from '@tezos-x/octez.js';
import { BeaconEvent, BeaconWallet } from '@tezos-x/octez.js-dapp-wallet';
import { NetworkType } from '@tezos-x/octez.js-dapp-wallet/types';

const Tezos = new TezosToolkit('https://YOUR_PREFERRED_RPC_URL');

const wallet = new BeaconWallet({
  name: 'MyAwesomeDapp',
  network: { type: NetworkType.SHADOWNET },
});

Tezos.setWalletProvider(wallet);

await wallet.client.subscribeToEvent(BeaconEvent.ACTIVE_ACCOUNT_SET, async () => {
  const pkh = await Tezos.wallet.pkh({ forceRefetch: true });
  // update the account shown in your dApp
});

await wallet.requestPermissions();

// Using the Wallet API, the configured wallet prepares, signs and broadcasts the transaction
const op = await Tezos.wallet.transfer({ to: publicKeyHash, amount: 2 }).send();
await op.confirmation(1);
// An included operation may still have failed: check its status
console.log(await op.status()); // 'applied'
```

## TezosToolkit examples of additional configuration

The `TezosToolkit` contains different default providers that are customizable to adapt to users' needs.

### Forger

`TezosToolkit` forges operations locally by default, with the `LocalForger` of `@tezos-x/octez.js-local-forging`. To check the local forging against the node, combine `LocalForger` and `RpcForger` with `CompositeForger`: it throws when their results differ.

```ts
import { CompositeForger, RpcForger } from '@tezos-x/octez.js';
import { localForger } from '@tezos-x/octez.js-local-forging';

Tezos.setForgerProvider(new CompositeForger([Tezos.getFactory(RpcForger)(), localForger]));
```

### Packer

To fetch values of the big map using the local implementation to pack data, replace the default `RpcPacker` with an instance of `MichelCodecPacker`:

```ts
import { MichelCodecPacker } from '@tezos-x/octez.js';
// Fetch values of the big map using local implementation to pack data
Tezos.setPackerProvider(new MichelCodecPacker());
```

### Poller configuration

Polling interval for operation confirmation can be set globally for a octez.js instance.

```js
Tezos.setProvider(
    {
        config: {
            confirmationPollingIntervalSecond: 5,
            confirmationPollingTimeoutSecond: 180
        }
    }
)
```

## Estimation

Use the `estimate` member to estimate fees, gas and storage of operations.

```ts
const estimate = await Tezos.estimate.transfer(transferParams);
```

## Stream

Use the `stream` member to subscribe to specific operations:

```ts
Tezos.setProvider({
    config: { shouldObservableSubscriptionRetry: true, streamerPollingIntervalMilliseconds: 15000 }
});

const bakerAttestationFilter = {
    and: [{ source: 'tz2TSvNTh2epDMhZHrw73nV9piBX7kLZ9K9m' }, { kind: 'attestation' }]
}

const bakerDelegation = {
    and: [{ destination: 'tz2TSvNTh2epDMhZHrw73nV9piBX7kLZ9K9m' }, { kind: 'delegation' }]
}

const sub = tezos.stream.subscribeOperation({
    or: [bakerAttestationFilter, bakerDelegation]
})

sub.on('data', console.log)
```

## Diagnostics

Operation confirmation tracing can be enabled with environment variables (Node.js, or any environment exposing `process.env`). Trace lines are JSON, prefixed with `[octez.js:op-trace]`, which makes them easy to grep in CI logs:

| Variable | Effect | Default |
| --- | --- | --- |
| `OCTEZJS_OP_TRACE` | Enable operation tracing when `true` or `1` | off |
| `OCTEZJS_OP_TRACE_VERBOSE` | Trace every confirmation, not only slow or failed ones, when `true` or `1` | off |
| `OCTEZJS_OP_TRACE_SLOW_MS` | Confirmations that take at least this many milliseconds are always traced | `60000` |

(`TAQUITO_OP_TRACE`, `TAQUITO_OP_TRACE_VERBOSE` and `TAQUITO_OP_TRACE_SLOW_MS` are deprecated aliases for the above, still honored when the `OCTEZJS_*` name is unset, and will be removed in a future release.)

HTTP-level tracing and retry settings are documented in the [`@tezos-x/octez.js-http-utils`](../octez.js-http-utils) package.

## Additional info

See the top-level [https://github.com/trilitech/octez.js](https://github.com/trilitech/octez.js) file for details on reporting issues, contributing and versioning.

## Disclaimer

THIS SOFTWARE IS PROVIDED "AS IS" AND ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

### External signing

`Tezos.prepareFor({ pkh, publicKey, proof })` prepares and estimates operations using public identity. The public key is optional for a revealed account, and the proof applies to BLS reveals. Use `toSignable()`, `attachSignature()` and `inject()` to obtain external approval and submit the exact signed bytes. The workflow returns the standard operation handle for confirmations. See the [detached signing guide](https://octez-js.tezos.com/docs/next/prepare/#detached-signing) for signature formats, provider capture and retry behavior.

## Documentation for LLMs and coding agents

The documentation is also published in machine-readable form:

- https://octez-js.tezos.com/llms.txt: the index of the documentation pages ([llms.txt](https://llmstxt.org) format);
- https://octez-js.tezos.com/llms-full.txt: the whole documentation of the released version in one Markdown file;
- the Markdown source of any page: append `.md` to its URL, for example https://octez-js.tezos.com/docs/next/wallet_API.md.
