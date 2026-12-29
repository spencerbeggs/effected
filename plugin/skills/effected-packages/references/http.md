# @effected/http

HTTP helpers over core `effect/http`. Bounded reads of a message body refuse a declared `content-length` over a byte cap before reading, stop the body stream as soon as it passes the cap, and fail with a typed error that carries the limit. `HttpMetrics` records an outbound request count, duration and retry count on instruments you declare, and `HttpTracing.withoutPropagation` keeps a client from sending trace context. It has no `node:` import, one runtime dependency (`@effected/telemetry`), `effect` the only peer, and nothing in `R`, so it runs on Node, Bun, Deno, browsers and Cloudflare Workers.

**To redact an HTTP header, a URL or a core HTTP client error, use `HttpRedaction` from [`@effected/crypto`](crypto.md), not this package.** It strips `authorization`, cookies and URL credentials. `HttpRedaction.cause` returns any other error unchanged, so a plain `Error` whose message holds a URL with credentials is yours to scrub.

## Why it exists

Core's `HttpClientResponse` reads a body whole (`text`, `json`, `arrayBuffer`) with no limit. Core's `HttpIncomingMessage.MaxBodySize` is read only on the server side (`HttpServerRequest`, multipart, the decompression middleware); no client response reads it. A body from a third party, a JWKS, a checksum file or a download, needs a cap the caller sets.

Core's client also records no metrics, and while a tracer is live it writes `b3` and `traceparent` on every request, which hand a third-party host your trace and span ids. Its only control is the `HttpClient.TracerPropagationEnabled` reference, with no client combinator. `HttpTracing` and `HttpMetrics` are the one copy of that transform and of the recording rule.

## Import

One namespace per module. Rolldown drops the members you do not use from a root import. Under esbuild, import the module subpath (`@effected/http/ResponseBody`) to get the same.

```ts
import { HttpMetrics, HttpTracing, ResponseBody } from "@effected/http";
```

The types are `ResponseBody.Options`, `HttpMetrics.Instruments`, `HttpMetrics.MethodTag`, `HttpMetrics.StatusClass` and `HttpMetrics.AttemptStatus`. The errors are `ResponseBody.HttpBodyTooLargeError` and `ResponseBody.HttpBodyDecodeError`; `Effect.catchTag` takes the class name alone.

## Core API

- **`ResponseBody.readLimited(message, { maxBytes })`** → `Effect<Uint8Array, E | ResponseBody.HttpBodyTooLargeError>`, where `message` is any core `HttpIncomingMessage<E>` (an `HttpClientResponse` has `E = HttpClientError`). `maxBytes` is a core `ByteSize.Input`: a number, a `bigint`, a `ByteSize` or a string such as `"1 MiB"`. A `content-length` of decimal digits only that names more than the cap fails with reason `"declared"` before a byte is read; a malformed header is ignored and the stream still bounds the read. The stream is counted by core's `Stream.limitBytes` and stops at the chunk that crosses the cap (reason `"streamed"`), so an absent or understated header cannot let the body grow. A body exactly `maxBytes` long reads in full. An invalid `maxBytes` is a defect.
- **`ResponseBody.readLimitedText(message, { maxBytes })`** → `Effect<string, E | ResponseBody.HttpBodyTooLargeError | ResponseBody.HttpBodyDecodeError>`. `readLimited`, then a strict UTF-8 decode: a malformed sequence fails `ResponseBody.HttpBodyDecodeError` instead of becoming U+FFFD. A leading BOM is dropped. The cap counts bytes, not characters.
- **`ResponseBody.HttpBodyTooLargeError`** — `{ maxBytes: number, reason: "declared" | "streamed", declaredBytes?: number }`. `declaredBytes` is set only for `"declared"`; a streamed overrun stops reading, so the full size is never known.
- **`ResponseBody.HttpBodyDecodeError`** — `{ cause }`, the decoder's `TypeError`.

```ts
import { ResponseBody } from "@effected/http";
import { Effect } from "effect";
import { HttpClient } from "effect/http";

const fetchManifest = (url: string) =>
  Effect.flatMap(HttpClient.get(url), (response) => ResponseBody.readLimitedText(response, { maxBytes: "1 MiB" }));
```

## Outbound metrics and trace context

- **`HttpTracing.withoutPropagation(client)`** → the same client type, with core's `HttpClient.TracerPropagationEnabled` off for every request. The client span still records. Wrap every client that talks to a third party.
- **`HttpMetrics.Instruments`** — `{ requests: Metric.Counter<number>, duration: Metric.Histogram<number>, retries?: Metric.Counter<number> }`. You declare the instruments (units `{request}`, `s`, `{retry}`); this package declares none.
- **`HttpMetrics.instrument(client, instruments)`** — each attempt updates `requests` with `http.request.method` and `status_class`, and `duration` with `http.request.method` and the seconds until the response headers arrive. A failure carrying a response (a status-filtered refusal) counts by its status, an interrupted attempt is `cancelled`, anything else is `error`.
- **`HttpMetrics.instrumentWithBody(client, instruments)`** — reads each body whole (`arrayBuffer`, cached, so your later read reuses it) inside the attempt, so `duration` includes it and a cancel mid-body is `cancelled`. Only a status error counts by its status. Adds `HttpClientError` to the client's error type.
- **`HttpMetrics.countRetries({ retries }, method, attempt, (counted) => Effect.retry(counted, policy))`** — counts each run of `attempt` after the first as one retry; the counter starts at zero on every run of the result.
- **`HttpMetrics.recordRetry({ retries }, method)`**, **`observeAttempt(instruments, method, status, failureStatus)`**, **`methodTag`**, **`statusClass`** — the retry count, the effect-level rule, and the closed tag values (`GET`…`OPTIONS` else `_OTHER`; `2xx`…`5xx`, `error`, `cancelled`).

```ts
import { HttpMetrics, HttpTracing } from "@effected/http";
import { Effect, Metric } from "effect";
import { HttpClient } from "effect/http";

const outbound = {
  requests: Metric.counter("myapp.http.requests", { attributes: { unit: "{request}" }, incremental: true }),
  duration: Metric.histogram("myapp.http.duration", { attributes: { unit: "s" }, boundaries: [0.1, 1, 10] }),
};

const client = Effect.map(HttpClient.HttpClient, (http) =>
  HttpMetrics.instrument(HttpTracing.withoutPropagation(http), outbound),
);
```

## Traps

- **Instrument before a status filter and inside a redirect walk.** `HttpClient.filterStatusOk(HttpMetrics.instrument(...))` counts a refused status by its class; `HttpClient.followRedirects(HttpMetrics.instrument(...))` counts each hop.
- **Count retries with `countRetries`, not a hand-kept counter.** A counter bumped on the first run counts attempts, and one created outside the effect counts a second run's first attempt as a retry.
- **In the kit, hand the instruments over as one family.** `const outbound = { requests, duration, retries } satisfies HttpMetrics.Instruments` in `src/internal/metrics.ts`, with `HttpMetrics` a namespace import of `@effected/http/HttpMetrics`, so `pnpm spans:check` lists the family's tags on each instrument. `satisfies`, not an annotation, keeps `retries` required for `recordRetry`.

- **Check the status first.** The read does not look at the status: pipe the client through `HttpClient.filterStatusOk`, or check `response.status`, before reading.
- **An absent body fails as the stream does.** A response with no body (a `204`, a `HEAD`) fails with core's `HttpClientError`, reason `EmptyBodyError`, from `response.stream`; a present, empty body reads as no bytes.
- **The cap counts decoded bytes.** A client that decompresses (fetch does) yields decoded bytes, while `content-length` counts the bytes on the wire.
- **Keep a stream error through `HttpRedaction.cause`** (from `@effected/crypto`) if your own error keeps it: core's `HttpClientError` holds the live request, credentials included. The read's own span ends without it, and without the body: only your spans above it can still carry the error.
