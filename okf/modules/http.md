---
type: Module
title: "@effected/http"
description: Bounded reads of an HTTP message body over core effect/http, with no node imports — refuse an oversized declared content-length before reading, stop the stream at a byte cap, and fail with a typed error carrying the limit.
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
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-14T17:46:50Z
x-okfit-integrity:
  generated:
    body: d7a0180763ea65fc
---

# `@effected/http`

`@effected/http` reads an HTTP message body whole while refusing one past a byte cap. It exists because core's client reads a response body (`text`, `json`, `arrayBuffer`) with no limit, and core's `HttpIncomingMessage.MaxBodySize` is read only on the server side (`HttpServerRequest`, multipart, the decompression middleware, `OtlpProxy`), never by `HttpClientResponse`.[^core-incoming-message][^core-client-response] So every kit package that fetches untrusted bytes wrote its own streamed cap: `jwt`'s `JwksResolver` (1 MiB, a declared `content-length` refused early) and `runtimes`' `RuntimeChecksum` (64 KiB), and `savvy-web/silk-action` needed the same for tool downloads.[^issue]

## Tier and dependencies

Boundary tier: it reads a message's body stream, so it does IO through core contracts, but it requires nothing in `R`. There is no `node:` import under `src/`, so it runs on Node, browsers and Cloudflare workerd, which [`jwt`](jwt.md) needs; the root entrypoint test walks every reachable module for a `node:` specifier. `peerDependencies` is `effect` alone and there are no runtime dependencies, which keeps it in the lowest kit layer beside `crypto` and `files`. A consumer takes it as a regular dependency: it holds no service and no shared instance, so nothing about it needs a peer.[^owner]

## Core-owned list

The streamed cap is core's `Stream.limitBytes`, given a `Stream.fail` of the typed error as its `onLimitReached`; the collect is core's `Stream.mkUint8Array`; the cap is a core `ByteSize.Input`, resolved with `ByteSize.fromInputUnsafe`.[^core-limit-bytes] What this package adds is the declared-length refusal before the stream is touched, the typed errors, a strict UTF-8 text variant, and the span. The `content-length` rule copies core's internal `parseContentLength` (decimal digits only), which core does not export, parsing as a `bigint` so a value past `Number.MAX_SAFE_INTEGER` compares exactly.[^core-http-body]

## Modules

| File | Responsibility |
| --- | --- |
| `src/ResponseBody.ts` | `ResponseBody.readLimited` (bytes) and `ResponseBody.readLimitedText` (strict UTF-8), and the `ResponseBodyReadOptions` interface |
| `src/HttpBodyTooLargeError.ts` | the tagged error for a body over the cap: `maxBytes`, `reason` (`"declared"` or `"streamed"`) and `declaredBytes` for a declared refusal |
| `src/HttpBodyDecodeError.ts` | the tagged error for a text body that is not UTF-8, with the decoder's error as `cause` |
| `src/internal/telemetry.ts` | the `Attr` registry |
| `src/index.ts` | root entrypoint, re-exporting by name only |

The package follows the [module-per-concept layout](../conventions/module-per-concept-layout.md); `ResponseBody` is a grouped-statics class with a private constructor.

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

Each public read is an `Effect.fn` span at the default level, `effected.http.ResponseBody.readLimited` and `effected.http.ResponseBody.readLimitedText`, annotated with `effected.http.max_bytes`. No body content, header value or URL is recorded. No metric: the reads sit inside a caller's outbound HTTP family, which counts the request.

## Testing

`__test__/ResponseBody.test.ts` serves bodies through `HttpClientResponse.fromWeb` over a web `Response`, as `FetchHttpClient` does. A counted `ReadableStream` with no prefetch errors on any pull past its allowance, so the stop-reading test fails if the read pulls one chunk too many, with a control that shows the same body does fail a read that keeps pulling; a declared refusal asserts zero pulls. Cases: a declared length over the cap and one past `MAX_SAFE_INTEGER`, a streamed overrun with no header, an understated header, exactly at the cap, one over, an empty body, an absent body, malformed headers, `ByteSize` and string caps, an invalid cap as a defect, the stream's own error kept, text decoding, the cap in bytes not characters, a non-UTF-8 body, and both spans.

## Consumers

- [`jwt`](jwt.md): `JwksResolver` reads a discovery document and a JWKS through `readLimitedText` under a 1 MiB cap, mapping both errors onto `JwtError` reason `jwksFetch`.
- [`runtimes`](runtimes.md): `RuntimeChecksum` reads a checksum file through `readLimitedText` under a 64 KiB cap, mapping `HttpBodyTooLargeError` onto `ChecksumFetchError` reason `too-large`, the stream's `HttpClientError` onto `network`, and `HttpBodyDecodeError` onto a `malformed` `ChecksumFileError`.
- `savvy-web/silk-action`: tool downloads.

[^issue]: <https://github.com/spencerbeggs/effected/issues/1699>
[^owner]: conversation with the repository owner
[^core-limit-bytes]: `.repos/effect/packages/effect/src/Stream.ts` — `limitBytes`
[^core-incoming-message]: `.repos/effect/packages/effect/src/http/HttpIncomingMessage.ts` — `HttpIncomingMessage`, `MaxBodySize`
[^core-client-response]: `.repos/effect/packages/effect/src/http/HttpClientResponse.ts` — the web response's `stream`, `text` and `arrayBuffer`
[^core-http-body]: `.repos/effect/packages/effect/src/http/internal/httpBody.ts` — `parseContentLength`
