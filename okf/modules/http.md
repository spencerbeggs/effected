---
type: Module
title: "@effected/http"
description: HTTP helpers every kit package shares over core effect/http, with no node imports — bounded body reads that refuse an oversized declared content-length and stop the stream at a byte cap, the outbound HTTP metric family recorded on a package's own instruments, and a client that sends no trace context.
status: draft
x-okfit-kind: package
resource: ../../packages/http
x-okfit-layer: L1
tags:
  - architecture
  - security
  - bundle
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1699
    title: "http: no bounded body read for an HttpClient response; runtimes and jwt each hand-roll one"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-12-14T00:00:00Z
  - id: core-limit-bytes
    resource: ../../.repos/effect/packages/effect/src/Stream.ts
    title: "Stream.limitBytes: takeWhile over a running bigint total, then the onLimitReached stream once the next chunk would cross the cap"
  - id: core-incoming-message
    resource: ../../.repos/effect/packages/effect/src/http/HttpIncomingMessage.ts
    title: "HttpIncomingMessage: headers and stream; MaxBodySize is a Context.Reference read only on the server side"
  - id: core-client-response
    resource: ../../.repos/effect/packages/effect/src/http/HttpClientResponse.ts
    title: "The web client response: stream fails EmptyBodyError for an absent body; text and arrayBuffer read whole, with no limit"
  - id: core-http-body
    resource: ../../.repos/effect/packages/effect/src/http/internal/httpBody.ts
    title: "parseContentLength: digits only, otherwise ignored (internal, not exported)"
  - id: issue-1572
    resource: https://github.com/spencerbeggs/effected/issues/1572
    title: "Instrument github-actions' own HTTP and guard the copied telemetry helpers"
  - id: core-http-client
    resource: ../../.repos/effect/packages/effect/src/http/HttpClient.ts
    title: "transform, TracerPropagationEnabled (a Context.Reference with no client combinator); no metrics"
  - id: helpers-decision
    resource: ../decisions/outbound-http-helpers-in-http.md
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-29T14:35:51Z
x-okfit-integrity:
  generated:
    body: 1cc2e9aa479b01cd
---

# `@effected/http`

`@effected/http` holds the HTTP behaviour every kit package that calls a third party shares: a bounded body read, the outbound HTTP metric family's recording, and a client that sends no trace context.

## Bounded body reads

`@effected/http` reads an HTTP message body whole while refusing one past a byte cap. It exists because core's client reads a response body (`text`, `json`, `arrayBuffer`) with no limit, and core's `HttpIncomingMessage.MaxBodySize` is read only on the server side (`HttpServerRequest`, multipart, the decompression middleware, `OtlpProxy`), never by `HttpClientResponse`.[^core-incoming-message][^core-client-response] So every kit package that fetches untrusted bytes wrote its own streamed cap: `jwt`'s `JwksResolver` (1 MiB, a declared `content-length` refused early) and `runtimes`' `RuntimeChecksum` (64 KiB), and `savvy-web/silk-action` needed the same for tool downloads.[^issue]

## Dependencies and IO

It reads a message's body stream, so it does IO through core contracts, but it requires nothing in `R`. There is no `node:` import under `src/`, so it runs on Node, browsers and Cloudflare workerd, which [`jwt`](jwt.md) needs; the root entrypoint test walks every reachable module for a `node:` specifier. `peerDependencies` is `effect` alone, and the one runtime dependency is [`@effected/telemetry`](telemetry.md) (pure, on `effect` alone), for the span veil, which keeps it in the low kit layer beside `crypto` and `files`. A consumer takes it as a regular dependency: it holds no service and no shared instance, so nothing about it needs a peer.[^owner]

## Outbound HTTP metrics and trace context

Core's `HttpClient` records no metrics and, while a tracer is live, writes `b3` and `traceparent` on every request; the only control is the `HttpClient.TracerPropagationEnabled` reference, with no client combinator.[^core-http-client] Every kit package that calls a third party needs both the outbound HTTP family and propagation off, so those copies (five metrics modules, thirteen inlined transforms) moved here by the owner's ruling on #1572.[^issue-1572][^helpers-decision]

- `HttpTracing.withoutPropagation(client)` is core's `HttpClient.transform` providing `TracerPropagationEnabled` as `false` to each request. The client span still records.
- `HttpMetrics` records on instruments the caller hands it as an `HttpMetrics.Instruments` (`requests`, `duration`, optional `retries`): it declares none, so each package's instruments keep their `effected.<segment>.http.*` names in that package's `metrics.ts`. `instrument(client, instruments)` counts and times each attempt until its response headers; `instrumentWithBody` reads the body whole inside the attempt (core caches `arrayBuffer`, so the caller's later read reuses it) and times through it; `countRetries(instruments, method, attempt, retry)` counts each run of `attempt` after the first as one retry, with a counter made per run of the result, and `recordRetry` counts one; `observeAttempt` is the effect-level rule both transforms use; `methodTag` and `statusClass` are the closed tag values.
- The outcome rules: an interrupted attempt is `cancelled` with its elapsed duration, a defect is `error`, a status outside 200 to 599 is `error`. Under `instrument` a failure carrying a response counts by its status; under `instrumentWithBody` only a status error does, because a body that failed to read is no complete response. Recording runs in an `Effect.onExit` handler, so it cannot fail, delay an interrupt or change the attempt's types.

## Core-owned list

The streamed cap is core's `Stream.limitBytes`, given a `Stream.fail` of the typed error as its `onLimitReached`; the collect is core's `Stream.mkUint8Array`; the cap is a core `ByteSize.Input`, resolved with `ByteSize.fromInputUnsafe`.[^core-limit-bytes] What this package adds is the declared-length refusal before the stream is touched, the typed errors, a strict UTF-8 text variant, and the span. The `content-length` rule copies core's internal `parseContentLength` (decimal digits only), which core does not export, parsing as a `bigint` so a value past `Number.MAX_SAFE_INTEGER` compares exactly.[^core-http-body]

## Modules

| File | Responsibility |
| --- | --- |
| `src/ResponseBody.ts` | `ResponseBody.readLimited` (bytes) and `ResponseBody.readLimitedText` (strict UTF-8), the `Options` interface, and the two errors: `HttpBodyTooLargeError` for a body over the cap (`maxBytes`, `reason`, and `declaredBytes` for a declared refusal) and `HttpBodyDecodeError` for a text body that is not UTF-8 (the decoder's error as `cause`) |
| `src/HttpMetrics.ts` | the recording functions and the `Instruments`, `MethodTag`, `StatusClass` and `AttemptStatus` types |
| `src/HttpTracing.ts` | `withoutPropagation` |
| `src/internal/telemetry.ts` | the `Attr` registry |
| `src/index.ts` | root entrypoint: three `export * as` lines |

Each module is a namespace of plain functions and types, following the [module shape](../conventions/module-shape.md), and the manifest's `"./*"` publishes each as a subpath. Kit packages import the subpath. An application bundled with esbuild should too: a namespace imported from the root keeps every member of the module under esbuild, while a subpath import keeps only what it uses. The two errors are declared in `ResponseBody`, which alone raises them, and keep their full names there. The options type is `ResponseBody.Options`, because `readLimitedText` is `readLimited` with a decode after it, one operation in two forms.

## Behaviour

- **Input.** Any core `HttpIncomingMessage<E>`, so an `HttpClientResponse` and an `HttpServerRequest` alike. The message's own stream error `E` (`HttpClientError` for a client response) stays in the error channel beside the cap's.
- **Declared length.** A `content-length` of decimal digits only that names more than the cap fails with reason `"declared"` before a byte is read. A malformed header (a sign, fraction, exponent, list or spaces) is ignored, as core ignores it, rather than refused: the streamed cap still bounds the read, so ignoring it loses nothing.
- **Streamed cap.** The body is counted as it arrives and the read stops at the chunk that takes the total past the cap, failing with reason `"streamed"`; no later chunk is pulled. A missing or understated `content-length` cannot let the body grow past the cap. A body exactly at the cap is read in full. The cap counts the bytes the stream yields, so a decompressing client counts decoded bytes.
- **Absent body.** Read from `message.stream`, so an absent body fails as that stream does: core's web client response fails with `HttpClientError` reason `EmptyBodyError`. A present, empty body reads as no bytes.
- **Text.** `readLimitedText` decodes strictly: a malformed sequence fails `HttpBodyDecodeError` rather than becoming U+FFFD. A leading byte order mark is dropped.
- **Invalid cap.** A `maxBytes` core's `ByteSize` refuses (negative, fractional, unparseable) is a defect: it is static configuration.

## Errors

`HttpBodyTooLargeError` is one tag with a `reason` literal rather than two tags, because a caller nearly always handles both refusals the same way (the body is too large) and reads `reason` only to report which. `maxBytes` is a number of bytes; `declaredBytes` is present only for `"declared"`, since a streamed overrun stops reading at the crossing chunk and so never learns the full size. `HttpBodyDecodeError` keeps the decoder's `TypeError` as `cause` and renders a fixed message.

## Observability

Each public read is an `Effect.fn` span at the default level, `effected.http.ResponseBody.readLimited` and `effected.http.ResponseBody.readLimitedText`, annotated with `effected.http.max_bytes`. No body content, header value or URL is recorded, in an attribute or in the span's exit: each span is veiled, so a success ends with an empty token in place of the body, and a stream's failure or defect ends with a stand-in that names the error's tag and its reason's tag (neither, when reading a custom error throws, so the caller still gets that error and not a defect). Core's `HttpClientError` holds the live request, `authorization` header included, and this package cannot scrub it with `HttpRedaction`, which lives in `crypto`, without an edge between two packages of one layer. The caller receives the body and the original error; `HttpBodyTooLargeError` and `HttpBodyDecodeError` hold neither and reach the span as they are. No metric of its own: the reads sit inside a caller's outbound HTTP family, which counts the request. `HttpMetrics` declares no instrument and opens no span; its `Metric.withAttributes(instruments.<role>, ...)` sites are the family's tag rule, and `pnpm spans:check` copies them onto each instrument a package hands it through a `satisfies HttpMetrics.Instruments` family, so the package's span index lists them and this package's index names them as shared.

## Testing

`__test__/ResponseBody.test.ts` serves bodies through `HttpClientResponse.fromWeb` over a web `Response`, as `FetchHttpClient` does. A counted `ReadableStream` with no prefetch errors on any pull past its allowance, so the stop-reading test fails if the read pulls one chunk too many, with a control that shows the same body does fail a read that keeps pulling; a declared refusal asserts zero pulls. Cases: a declared length over the cap and one past `MAX_SAFE_INTEGER`, a streamed overrun with no header, an understated header, exactly at the cap, one over, an empty body, an absent body, malformed headers, `ByteSize` and string caps, an invalid cap as a defect, the stream's own error kept, text decoding, the cap in bytes not characters, a non-UTF-8 body, both spans, and what each span ends with for a broken stream, a success, a non-error failure and a defect, searched for a planted token, path segment and body.

`__test__/HttpMetrics.test.ts` declares instruments as a package does and reads them through `MetricSnapshot.isolated`: the tag values, a success timed by `TestClock`, a typed failure, a defect, an interruption counted `cancelled` with its elapsed time, a status-filtered refusal, a decode failure carrying a response under each transform (the discriminating pair), the body read once inside the attempt, and retries by method. `__test__/HttpTracing.test.ts` shows the bare client propagating (the control), the wrapped one not, and the client span still recorded under the caller's.

`__test__/surface.test.ts` pins each module's and the index's exports, and `__test__/integration/built-package.int.test.ts` installs the built package in a scratch consumer: its export map, one class per error across the entries, and the names a consumer's own declarations use.

## Consumers

- [`jwt`](jwt.md): `JwksResolver` reads a discovery document and a JWKS through `readLimitedText` under a 1 MiB cap, mapping both errors onto `JwtError` reason `jwksFetch`.
- [`runtimes`](runtimes.md): `RuntimeChecksum` reads a checksum file through `readLimitedText` under a 64 KiB cap, mapping `HttpBodyTooLargeError` onto `ChecksumFetchError` reason `too-large`, the stream's `HttpClientError` onto `network`, and `HttpBodyDecodeError` onto a `malformed` `ChecksumFileError`.
- `savvy-web/silk-action`: tool downloads.
- `HttpMetrics` and `HttpTracing`: [`github`](github.md) (`instrumentWithBody`, retries), [`github-actions`](github-actions.md) (`instrument`, retries), [`jwt`](jwt.md), [`npm`](npm.md), [`s3`](s3.md), [`sbom`](sbom.md) and [`runtimes`](runtimes.md) (`instrument`, retries in `runtimes`).

[^issue]: <https://github.com/spencerbeggs/effected/issues/1699>
[^owner]: conversation with the repository owner
[^core-limit-bytes]: `.repos/effect/packages/effect/src/Stream.ts` — `limitBytes`
[^core-incoming-message]: `.repos/effect/packages/effect/src/http/HttpIncomingMessage.ts` — `HttpIncomingMessage`, `MaxBodySize`
[^core-client-response]: `.repos/effect/packages/effect/src/http/HttpClientResponse.ts` — the web response's `stream`, `text` and `arrayBuffer`
[^core-http-body]: `.repos/effect/packages/effect/src/http/internal/httpBody.ts` — `parseContentLength`
[^issue-1572]: <https://github.com/spencerbeggs/effected/issues/1572>
[^core-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts` — `transform`, `TracerPropagationEnabled`
[^helpers-decision]: [Outbound HTTP helpers live in `@effected/http`](../decisions/outbound-http-helpers-in-http.md)
