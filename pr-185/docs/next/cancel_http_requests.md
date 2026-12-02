# Cancel HTTP requests

Having octez.js implemented in composable modules is a design choice to allow users to customize the modules to meet some of their specific needs.

One of these needs might be the ability to **cancel** HTTP requests to optimize the network. octez.js has heavy methods that make a lot of requests to the RPC. For example, in some cases, users might want to cancel a call almost immediately when using it in user interfaces.

`HttpBackend` accepts an [AbortSignal](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal) in the `signal` option of each request. Aborting it stops the request and any pending retry wait, and the request rejects with the signal's reason. `RpcClient` methods take no signal, so give the `RpcClient` an `HttpBackend` that adds one to every request.

#### Create a cancellable `HttpBackend`
Create a class called `CancellableHttpBackend` which extends the `HttpBackend` class. It adds the signal of its own [AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) to each request, and leaves the rest to `HttpBackend`: the per-attempt timeout, the retries and the typed errors (`HttpTimeoutError`, `HttpRequestFailed`, `HttpResponseError`) are kept.

```typescript
import { HttpBackend, HttpRequestOptions } from '@tezos-x/octez.js-http-utils';

class CancellableHttpBackend extends HttpBackend {
  private abortController = new AbortController();

  cancelRequests() {
    this.abortController.abort();
    // Later requests get a new, unaborted signal
    this.abortController = new AbortController();
  }

  private withSignal(options: HttpRequestOptions): HttpRequestOptions {
    const signal = options.signal
      ? AbortSignal.any([options.signal, this.abortController.signal])
      : this.abortController.signal;
    return { ...options, signal };
  }

  createRequest<T>(options: HttpRequestOptions, data?: object | string): Promise<T> {
    return super.createRequest<T>(this.withSignal(options), data);
  }

  createRequestBytes(options: HttpRequestOptions, maxResponseBytes: number): Promise<Uint8Array> {
    return super.createRequestBytes(this.withSignal(options), maxResponseBytes);
  }
}
```

#### Use it in the `RpcClient`
Pass the backend to the `RpcClient` constructor, and set the `RpcClient` on the `TezosToolkit` instance:

```typescript
import { TezosToolkit } from '@tezos-x/octez.js';
import { RpcClient } from '@tezos-x/octez.js-rpc';
import { InMemorySigner } from '@tezos-x/octez.js-signer';

const httpBackend = new CancellableHttpBackend();
const Tezos = new TezosToolkit(new RpcClient('your_RPC_URL', 'main', httpBackend));
Tezos.setSignerProvider(await InMemorySigner.fromSecretKey('your_key'));
```

#### Cancel the requests
To cancel the requests in progress, call:

```typescript
httpBackend.cancelRequests();
```

> [!NOTE]
> This example cancels every RPC request in progress when it is triggered. There are other ways to override and modify octez.js, and this example is just one of many possible implementations.
