# octez.js HTTP Utilities package
*TypeDoc style documentation is available [here](https://octez-js.tezos.com/typedoc/)*

`@tezos-x/octez.js-http-utils` is an npm package that provides developers with http functionality for octez.js.

## General Information

The `HttpBackend` class contains a `createRequest` method which accepts options to be passed for the HTTP request (url, method, timeout, json, query, headers). This method will help users interact with the RPC with a more familiar HTTP format.

Parameters for `createRequest`:

`url`(string): RPC URL pointing to the Tezos node 
`method`(string): HTTP method of the request
`timeout`(number): request timeout 
`json`(boolean): Parse response into JSON when set to `true`; defaults to `true`
`query`(object): Query that we would like to pass as an HTTP request
`headers`(object): HTTP request header


## Install
The package(s) need to be installed as follows
```
npm install @tezos-x/octez.js-http-utils
```

## Usage
Create an instance of `HttpBackend` and call it's member function `createRequest` to construct an HTTP request. 
```ts
import { HttpBackend } from '@tezos-x/octez.js-http-utils';

const httpBackend = new HttpBackend();
const response = httpBackend.createRequest<string>({
    url: `/chains/${chain}/blocks/${block}/context/contracts/${address}/script`,
    method: 'GET',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    json: false
});

```

## Additional Info
octez.js uses the built-in `globalThis.fetch` (requires Node.js >= 22 or a browser environment).

### Configuration through environment variables

| Variable | Effect | Default |
| --- | --- | --- |
| `OCTEZJS_HTTP_TRACE` | Emit one JSON log line per request (prefixed `[octez.js:http-trace]`) when `true` or `1` | off |
| `OCTEZJS_HTTP_RETRY_COUNT` | Maximum number of retries for transient failures and rate-limited (`429`) requests | `1` |
| `OCTEZJS_HTTP_RETRY_BASE_MS` | Base delay in milliseconds for the exponential backoff (a `Retry-After` header takes precedence) | `100` |

(`TAQUITO_HTTP_TRACE`, `TAQUITO_HTTP_RETRY_COUNT` and `TAQUITO_HTTP_RETRY_BASE_MS` are deprecated aliases for the above,
still honored when the `OCTEZJS_*` name is unset, and will be removed in a future release.)

See the top-level https://github.com/trilitech/octez.js file for details on reporting issues, contributing, and versioning.

## Retries and rate limits

`HttpBackend` retries transport failures (such as socket resets and DNS errors) and the transient
HTTP statuses `429`, `502`, `503` and `504`. It retries GET requests and the POST endpoints that are
safe to repeat: `/helpers/forge/operations`, `/helpers/preapply/operations`, the
`/helpers/scripts/` family and `/injection/operation`. Status retries and transport retries share
`OCTEZJS_HTTP_RETRY_COUNT`, which defaults to one retry. Set it to zero to disable both.

`Retry-After` can contain integer seconds or an HTTP date. A delay up to 30 seconds, and no longer
than the request timeout, is honored. For a `429`, a longer delay returns the original HTTP error
instead of retrying early; for a `502`, `503` or `504`, a longer delay is ignored and the request
is retried after the backoff. Missing or invalid headers use the exponential backoff with jitter.
Past dates retry without a delay. Browsers can read this header only when the server exposes it
through CORS.

`HttpBackend` discards the unused body of a retried response in the background, so that a quick
response can leave the connection open for reuse. It cancels the read after 10 ms or 64 KiB; this
does not delay the retry. If the response ends the retry sequence, `HttpResponseError` still
includes the response body when it can be read. The attempt timer is cleared before waiting: the
timeout applies to each attempt, not to the whole request and retry sequence. A caller `signal`
cancels any retry wait, after a status or a transport failure.

## Disclaimer

THIS SOFTWARE IS PROVIDED "AS IS" AND ANY EXPRESSED OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE REGENTS OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
