/**
 * @packageDocumentation
 * @module @tezos-x/octez.js-http-utils
 */

if (typeof globalThis.fetch !== 'function') {
  throw new Error(
    'No fetch implementation available. Requires Node.js >= 22 or a browser environment.'
  );
}

const env = typeof process !== 'undefined' ? process.env : undefined;

// TODO: TAQUITO_HTTP_* are deprecated in favor of OCTEZJS_HTTP_*; remove once consumers migrate.
const HTTP_ENV_VAR_RENAMES: [old: string, replacement: string][] = [
  ['TAQUITO_HTTP_TRACE', 'OCTEZJS_HTTP_TRACE'],
  ['TAQUITO_HTTP_RETRY_COUNT', 'OCTEZJS_HTTP_RETRY_COUNT'],
  ['TAQUITO_HTTP_RETRY_BASE_MS', 'OCTEZJS_HTTP_RETRY_BASE_MS'],
];
for (const [oldName, newName] of HTTP_ENV_VAR_RENAMES) {
  if (env?.[oldName] !== undefined) {
    console.warn(
      `${oldName} is deprecated and will be removed in a future release; use ${newName} instead.`
    );
  }
}

const isHttpTraceEnabled = () => {
  const trace = env?.OCTEZJS_HTTP_TRACE ?? env?.TAQUITO_HTTP_TRACE;
  return (trace !== undefined && /^(1|true)$/i.test(trace)) || env?.RUNNER_DEBUG === '1';
};
const parsedHttpRetryCount = Number(
  env?.OCTEZJS_HTTP_RETRY_COUNT ?? env?.TAQUITO_HTTP_RETRY_COUNT ?? '1'
);
const httpRetryCount =
  Number.isFinite(parsedHttpRetryCount) && parsedHttpRetryCount >= 0
    ? Math.floor(parsedHttpRetryCount)
    : 1;
const parsedHttpRetryBaseMs = Number(
  env?.OCTEZJS_HTTP_RETRY_BASE_MS ?? env?.TAQUITO_HTTP_RETRY_BASE_MS ?? '100'
);
const httpRetryBaseMs =
  Number.isFinite(parsedHttpRetryBaseMs) && parsedHttpRetryBaseMs >= 0
    ? parsedHttpRetryBaseMs
    : 100;

import { STATUS_CODE } from './status_code';
import {
  formatErrorCauseChain,
  HttpRequestFailed,
  HttpResponseError,
  HttpTimeoutError,
} from './errors';
import { classifyTransportError } from './transport-errors';

export * from './status_code';
export { VERSION } from './version';
export { HttpRequestFailed, HttpResponseError, HttpTimeoutError } from './errors';
export { classifyTransportError } from './transport-errors';
export type { ClassifiedTransportError, TransportErrorKind } from './transport-errors';

type ObjectType = Record<string, any>;

const normalizeTraceUrl = (url: string) => {
  try {
    const parsedUrl = new URL(url);
    return `${parsedUrl.origin}${parsedUrl.pathname}`;
  } catch {
    return url.split('?')[0];
  }
};

const traceHttp = (buildPayload: () => Record<string, unknown>) => {
  if (!isHttpTraceEnabled()) {
    return;
  }
  // JSON logs make CI-side grepping and aggregation much easier.
  console.log(`[octez.js:http-trace] ${JSON.stringify(buildPayload())}`);
};

const isRetriableRequest = (method: string, url: string) => {
  const normalizedMethod = method.toUpperCase();

  if (normalizedMethod === 'GET') {
    return true;
  }

  if (normalizedMethod !== 'POST') {
    return false;
  }

  const normalizedUrl = normalizeTraceUrl(url);
  return (
    normalizedUrl.endsWith('/helpers/forge/operations') ||
    normalizedUrl.endsWith('/helpers/preapply/operations') ||
    // The whole /helpers/scripts/ family (pack_data, unpack_data, run_code,
    // run_view, run_script_view, simulate_operation, run_operation, ...) is
    // pure read-only computation against the current context -- nothing here
    // mutates chain state or the mempool, so retrying is always safe. This
    // used to enumerate simulate_operation/run_operation individually, which
    // left siblings like pack_data with no retry at all: a single transient
    // 502 from getBigMapKeyByID's pack_data call failed a whole test outright
    // despite TAQUITO_HTTP_RETRY_COUNT being set, because pack_data wasn't on
    // the list.
    normalizedUrl.includes('/helpers/scripts/') ||
    // Safe to retry: ops are content-addressed, mempool deduplicates identical bytes,
    // and counter prevents replay. If the first request secretly succeeded but the
    // connection dropped, the retry may get a 500 (async_injection_failed) which
    // propagates to the caller via HttpResponseError (not retried). No silent corruption,
    // but the caller may see an error despite the op being on-chain.
    normalizedUrl.endsWith('/injection/operation')
  );
};

// Transient gateway/proxy errors: the node is briefly unreachable behind its
// reverse proxy (e.g. nginx 502/503/504), not a deterministic application error
// like a 4xx or a protocol 500. 429 (rate limited) is transient in the same
// sense -- the server is explicitly telling the caller to slow down and retry,
// often naming exactly how long via Retry-After (see retryAfterMs below).
// Safe to retry for idempotent/retriable requests.
const isTransientServerError = (status: number) =>
  status === 429 || status === 502 || status === 503 || status === 504;

// A server sending 429/503 may include a Retry-After header naming the wait
// itself, either as delay-seconds or an HTTP-date (RFC 9110 SS10.2.3). Honoring
// it beats guessing via exponential backoff -- retrying too soon just earns
// another 429. A delay above this bound (or above the request timeout) is not
// waited for: the response is returned as an error instead of being retried early.
const maxRetryAfterMs = 30_000;
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Accept HTTP-date's three specified forms, without Date.parse's loose date syntax.
function retryAfterDelay(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const imf =
    /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), (\d{2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(
      text
    );
  const rfc850 =
    /^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday), (\d{2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(
      text
    );
  const asctime =
    /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) ( [1-9]|0[1-9]|[12]\d|3[01]) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(
      text
    );
  const match =
    imf ??
    rfc850 ??
    (asctime
      ? [
          asctime[0],
          asctime[1],
          asctime[3],
          asctime[2],
          asctime[7],
          asctime[4],
          asctime[5],
          asctime[6],
        ]
      : null);
  if (!match) return undefined;
  const day = Number(match[2]);
  const month = months.indexOf(match[3]);
  let year = Number(match[4]);
  const hour = Number(match[5]);
  const minute = Number(match[6]);
  const second = Number(match[7]);
  const date = new Date(0);
  if (rfc850) {
    const cutoff = new Date(Date.now());
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() + 50);
    year += Math.floor(cutoff.getUTCFullYear() / 100) * 100;
    date.setUTCFullYear(year, month, day);
    date.setUTCHours(hour, minute, Math.min(second, 59), 0);
    if (date.getTime() > cutoff.getTime()) year -= 100;
  }
  date.setUTCFullYear(year, month, day);
  date.setUTCHours(hour, minute, Math.min(second, 59), 0);
  const weekday = match[1].slice(0, 3);
  if (
    second > 60 ||
    (second === 60 && (hour !== 23 || minute !== 59)) ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    weekdays[date.getUTCDay()] !== weekday
  )
    return undefined;
  return Math.max(0, date.getTime() + (second === 60 ? 1000 : 0) - Date.now());
}

// Waits between attempts. A caller signal cancels the wait, so an abandoned request neither
// keeps retrying nor keeps the process alive until the delay ends.
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    // A caller's earlier listener must not suppress cancellation of this wait
    // (for example with stopImmediatePropagation): listen on a signal of our own.
    const waitSignal = signal ? AbortSignal.any([signal]) : undefined;
    const onAbort = () => {
      clearTimeout(timer);
      reject(waitSignal?.reason);
    };
    const timer = setTimeout(() => {
      waitSignal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    waitSignal?.addEventListener('abort', onAbort, { once: true });
  });

const retryBodyDrainLimit = 64 * 1024;
const retryBodyDrainTimeoutMs = 10;

// Reads and drops the body of a response that is retried, so that a small body that is already
// there leaves the connection open for reuse. The read is cancelled after 64 KiB or 10 ms; it
// runs in the background and never delays the retry.
const discardRetryBody = async (body: ReadableStream<Uint8Array> | null): Promise<void> => {
  if (!body) return;
  const reader = body.getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  const timer = setTimeout(cancel, retryBodyDrainTimeoutMs);
  try {
    let remaining = retryBodyDrainLimit;
    while (remaining >= 0) {
      const { done, value } = await reader.read();
      if (done) return;
      remaining -= Math.max(1, value.byteLength);
    }
  } finally {
    clearTimeout(timer);
    cancel();
    reader.releaseLock();
  }
};

const readBoundedBytes = async (
  response: Response,
  maxResponseBytes: number
): Promise<Uint8Array> => {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxResponseBytes) {
        throw new RangeError(`HTTP response exceeds ${maxResponseBytes} bytes`);
      }
      chunks.push(value);
    }
  } finally {
    // Cancel on limits/read failures, and release the stream before retrying.
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

/** Options for {@link HttpBackend.createRequest}. */
export interface HttpRequestOptions {
  /** RPC endpoint URL. */
  url: string;
  /** HTTP method. Defaults to `'GET'`. */
  method?: 'GET' | 'POST';
  /** Per-attempt timeout in milliseconds, including response body reads. Defaults to the backend's constructor value (30 000 ms). */
  timeout?: number;
  /** Optional caller cancellation, independent of the per-attempt timeout. */
  signal?: AbortSignal;
  /** Parse the response as JSON. When `false`, returns raw text. Defaults to `true`. */
  json?: boolean;
  /** Query parameters appended to the URL as a query string. */
  query?: ObjectType;
  /** HTTP headers. `Content-Type: application/json` is set by default if not provided. */
  headers?: { [key: string]: string };
}

/**
 * HTTP client used by octez.js to communicate with Tezos RPC nodes.
 *
 * Uses `globalThis.fetch` (Node.js >= 22 built-in or browser native).
 * Retries eligible transport failures, such as socket resets and DNS errors, and
 * transient server responses (429/502/503/504) on idempotent/retriable requests,
 * honoring a Retry-After header when the server sends one, else falling back to
 * exponential backoff with jitter. Requests that fail with {@link HttpTimeoutError}
 * are not retried. Configure via environment variables:
 *
 * - `OCTEZJS_HTTP_RETRY_COUNT` - max retries (default `1`)
 * - `OCTEZJS_HTTP_RETRY_BASE_MS` - base delay in ms (default `100`)
 * - `OCTEZJS_HTTP_TRACE` - emit JSON request logs when `true` or `1`
 * - `TAQUITO_HTTP_RETRY_COUNT` / `TAQUITO_HTTP_RETRY_BASE_MS` / `TAQUITO_HTTP_TRACE` -
 *   deprecated aliases for the above, still honored when the `OCTEZJS_*` name is unset
 */
export class HttpBackend {
  /**
   * @param timeout - Default per-attempt request timeout in milliseconds (default `30000`).
   */
  constructor(private timeout: number = 30000) {}

  /** Serialize an object into a URL query string (including the leading `?`). */
  protected serialize(obj?: ObjectType) {
    if (!obj) {
      return '';
    }

    const str = [];
    for (const p in obj) {
      // eslint-disable-next-line no-prototype-builtins
      if (obj.hasOwnProperty(p) && typeof obj[p] !== 'undefined') {
        const val = obj[p];
        // query arguments can have no value so we need some way of handling that
        // example https://domain.com/query?all
        if (val === null) {
          str.push(encodeURIComponent(p));
          continue;
        }
        const prop = typeof val.toJSON === 'function' ? val.toJSON() : val;
        if (prop === null) {
          str.push(encodeURIComponent(p));
          continue;
        }
        // another use case is multiple arguments with the same name
        // they are passed as array
        if (Array.isArray(prop)) {
          prop.forEach((item) => {
            str.push(encodeURIComponent(p) + '=' + encodeURIComponent(item));
          });
          continue;
        }
        str.push(encodeURIComponent(p) + '=' + encodeURIComponent(prop));
      }
    }
    const serialized = str.join('&');
    if (serialized) {
      return `?${serialized}`;
    } else {
      return '';
    }
  }

  /**
   * Send an HTTP request to the given URL, with automatic retries on retriable transport
   * errors and transient server statuses (`429`, `502`, `503`, `504`) for retriable requests.
   * The timeout covers headers and body reads for each attempt. Non-abort errors
   * reading a successful response body, including JSON parse errors, propagate unchanged.
   * Failures reading an HTTP error response body retain the status-based retry policy.
   *
   * @param options - Request configuration (URL, method, per-attempt timeout, headers, etc.).
   * @param data - Request body, serialized to JSON via `JSON.stringify`.
   * @returns The parsed JSON response (or raw text when `json: false`).
   * @throws {@link HttpResponseError} when the server returns HTTP status >= 400 (after any applicable retries).
   * @throws {@link HttpTimeoutError} when an attempt times out before response headers or while reading a successful response body.
   * @throws {@link HttpRequestFailed} for transport failures before reading a successful body.
   */
  async createRequest<T>(options: HttpRequestOptions, data?: object | string): Promise<T> {
    return this.request(options, data, async (response) => {
      if (options.json !== false) {
        return response.json() as Promise<T>;
      }
      // The existing generic API lets callers specify the raw text result type.
      return response.text() as unknown as Promise<T>;
    });
  }

  /** Fetch binary data without text decoding, with a bound on buffered response bytes. */
  async createRequestBytes(
    options: HttpRequestOptions,
    maxResponseBytes: number
  ): Promise<Uint8Array> {
    if (!Number.isSafeInteger(maxResponseBytes) || maxResponseBytes <= 0) {
      throw new RangeError('maxResponseBytes must be a positive safe integer');
    }
    const readBytes = (response: Response) => readBoundedBytes(response, maxResponseBytes);
    return this.request(options, undefined, readBytes, async (response) =>
      new TextDecoder().decode(await readBytes(response))
    );
  }

  private async request<T>(
    { url, method, timeout = this.timeout, signal, query, headers = {} }: HttpRequestOptions,
    data: object | string | undefined,
    readResponse: (response: Response) => Promise<T>,
    readErrorResponse: (response: Response) => Promise<string> = (response) => response.text()
  ) {
    // Serializes query params
    const urlWithQuery = url + this.serialize(query);
    const methodValue = String(method ?? 'GET');

    // Default Content-Type without mutating the caller's headers object
    const requestHeaders: { [key: string]: string } = {
      'Content-Type': 'application/json',
      ...headers,
    };

    // Serialized once on first attempt, reused on retries for byte-stable requests.
    let body: string | undefined;
    let bodySerialized = false;

    for (let attempt = 0; attempt <= httpRetryCount; attempt++) {
      signal?.throwIfAborted();
      // Creates a new AbortController instance to handle timeouts
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeout);
      const requestStartedAt = Date.now();
      let readingResponseBody = false;

      try {
        if (!bodySerialized) {
          body = JSON.stringify(data);
          bodySerialized = true;
        }

        const response = await globalThis.fetch(urlWithQuery, {
          method,
          headers: requestHeaders,
          body,
          signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
        });

        if (typeof response === 'undefined') {
          throw new Error('Response is undefined');
        }

        // Handle responses with status code >= 400
        if (response.status >= 400) {
          // Retry transient errors (429/502/503/504) for retriable requests,
          // instead of failing the caller on a momentary node/proxy blip or a
          // rate limit the server itself expects to be retried. A Retry-After
          // longer than 30 seconds or than the request timeout cannot be honoured
          // within the caller's time budget: a rate limit (429) is then returned as
          // an error at once, while a gateway error (502/503/504) ignores the header
          // and uses the backoff, as for a missing header. The decision uses only the
          // status and headers: a retried response's body is not read.
          const retryAfterHeaderMs = retryAfterDelay(response.headers?.get?.('Retry-After'));
          const retryAfterTooLong =
            retryAfterHeaderMs !== undefined &&
            retryAfterHeaderMs > Math.min(maxRetryAfterMs, timeout);
          const retryAfterMs = retryAfterTooLong ? undefined : retryAfterHeaderMs;
          if (
            attempt < httpRetryCount &&
            isTransientServerError(response.status) &&
            isRetriableRequest(methodValue, urlWithQuery) &&
            !(retryAfterTooLong && response.status === STATUS_CODE.TOO_MANY_REQUESTS)
          ) {
            const exponential = httpRetryBaseMs * Math.pow(2, attempt);
            const jitter = Math.floor(Math.random() * httpRetryBaseMs);
            const retryDelayMs = retryAfterMs ?? exponential + jitter;
            traceHttp(() => ({
              stage: 'request-retry',
              method: methodValue,
              url: normalizeTraceUrl(urlWithQuery),
              status: response.status,
              elapsedMs: Date.now() - requestStartedAt,
              attempt: attempt + 1,
              maxAttempts: httpRetryCount + 1,
              retryDelayMs,
              retryAfterHeaderHonored: retryAfterMs !== undefined,
            }));
            // The attempt is over: its deadline must not run during the wait.
            clearTimeout(t);
            // Draining a small, ready body preserves the connection without delaying the retry.
            void discardRetryBody(response.body).catch(() => undefined);
            await sleep(retryDelayMs, signal);
            continue;
          }
          let errorData = '';
          try {
            errorData = await readErrorResponse(response);
          } catch {
            // If reading the error body fails (e.g. socket reset or timeout mid-error-body),
            // keep the HTTP status and status text for the error.
            errorData = response.statusText || '';
          }
          traceHttp(() => ({
            stage: 'response-error',
            method: methodValue,
            url: normalizeTraceUrl(urlWithQuery),
            status: response.status,
            elapsedMs: Date.now() - requestStartedAt,
          }));
          throw new HttpResponseError(
            `Http error response: (${response.status}) ${errorData}`,
            response.status as STATUS_CODE,
            response.statusText,
            errorData,
            urlWithQuery
          );
        }

        traceHttp(() => ({
          stage: 'response-ok',
          method: methodValue,
          url: normalizeTraceUrl(urlWithQuery),
          status: response.status,
          elapsedMs: Date.now() - requestStartedAt,
        }));

        // Keep the deadline active while retaining the existing body-error policy.
        readingResponseBody = true;
        return await readResponse(response);
      } catch (e: unknown) {
        // The failed attempt is over: its deadline must not run during a retry wait.
        clearTimeout(t);
        if (signal?.aborted) throw e;
        // Preserve the public JSON parse error; it is not a transport failure.
        if (e instanceof SyntaxError) throw e;
        // HttpResponseError is an application-level error (status >= 400), not a transport error.
        // Short-circuit before classification to prevent RPC body text (which may contain
        // strings like "connection reset") from being misclassified as a transport error.
        if (e instanceof HttpResponseError) {
          traceHttp(() => ({
            stage: 'http-response-error',
            method: methodValue,
            url: normalizeTraceUrl(urlWithQuery),
            elapsedMs: Date.now() - requestStartedAt,
            status: e.status,
          }));
          throw e;
        }

        const classified = e instanceof Error ? classifyTransportError(e) : undefined;
        // Preserve body-read and JSON parse errors without transport wrapping or retries.
        // An aborted body read still uses the request's timeout error.
        if (readingResponseBody && classified?.kind !== 'abort') {
          throw e;
        }
        const isRetriableTransport =
          classified !== undefined && classified.kind !== 'abort' && classified.kind !== 'tls';
        const shouldRetry =
          attempt < httpRetryCount &&
          isRetriableRequest(methodValue, urlWithQuery) &&
          isRetriableTransport;

        if (shouldRetry) {
          const exponential = httpRetryBaseMs * Math.pow(2, attempt);
          const jitter = Math.floor(Math.random() * httpRetryBaseMs);
          const retryDelayMs = exponential + jitter;
          traceHttp(() => ({
            stage: 'request-retry',
            method: methodValue,
            url: normalizeTraceUrl(urlWithQuery),
            elapsedMs: Date.now() - requestStartedAt,
            attempt: attempt + 1,
            maxAttempts: httpRetryCount + 1,
            retryDelayMs,
            error: formatErrorCauseChain(e),
            transportKind: classified?.kind,
          }));
          await sleep(retryDelayMs, signal);
          continue;
        }

        if (classified?.kind === 'abort') {
          traceHttp(() => ({
            stage: 'timeout',
            method: methodValue,
            url: normalizeTraceUrl(urlWithQuery),
            elapsedMs: Date.now() - requestStartedAt,
            timeoutMs: timeout,
          }));
          throw new HttpTimeoutError(timeout, urlWithQuery);
        } else {
          traceHttp(() => ({
            stage: 'request-failed',
            method: methodValue,
            url: normalizeTraceUrl(urlWithQuery),
            elapsedMs: Date.now() - requestStartedAt,
            error: formatErrorCauseChain(e),
            transportKind: classified?.kind,
          }));
          const cause = e instanceof Error ? e : new Error(String(e));
          throw new HttpRequestFailed(methodValue, urlWithQuery, cause, classified);
        }
      } finally {
        clearTimeout(t);
      }
    }

    throw new Error('Unexpected request retry flow');
  }
}
