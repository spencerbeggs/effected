# @effected/http

Bounded reads of an HTTP message body over core `effect/http`: refuse a declared `content-length` over a byte cap before reading, stop the body stream as soon as it passes the cap, and fail with a typed error that carries the limit. Boundary tier: no `node:` import, no runtime dependency, `effect` the only peer, and nothing in `R`, so it runs on Node, Bun, Deno, browsers and Cloudflare Workers.

## Why it exists

Core's `HttpClientResponse` reads a body whole (`text`, `json`, `arrayBuffer`) with no limit. Core's `HttpIncomingMessage.MaxBodySize` is read only on the server side (`HttpServerRequest`, multipart, the decompression middleware); no client response reads it. A body from a third party, a JWKS, a checksum file or a download, needs a cap the caller sets.

## Import

```ts
import { HttpBody, HttpBodyDecodeError, HttpBodyTooLargeError } from "@effected/http";
import type { HttpBodyReadOptions } from "@effected/http";
```

## Core API

- **`HttpBody.readLimited(message, { maxBytes })`** → `Effect<Uint8Array, E | HttpBodyTooLargeError>`, where `message` is any core `HttpIncomingMessage<E>` (an `HttpClientResponse` has `E = HttpClientError`). `maxBytes` is a core `ByteSize.Input`: a number, a `bigint`, a `ByteSize` or a string such as `"1 MiB"`. A `content-length` of decimal digits only that names more than the cap fails with reason `"declared"` before a byte is read; a malformed header is ignored and the stream still bounds the read. The stream is counted by core's `Stream.limitBytes` and stops at the chunk that crosses the cap (reason `"streamed"`), so an absent or understated header cannot let the body grow. A body exactly `maxBytes` long reads in full. An invalid `maxBytes` is a defect.
- **`HttpBody.readLimitedText(message, { maxBytes })`** → `Effect<string, E | HttpBodyTooLargeError | HttpBodyDecodeError>`. `readLimited`, then a strict UTF-8 decode: a malformed sequence fails `HttpBodyDecodeError` instead of becoming U+FFFD. A leading BOM is dropped. The cap counts bytes, not characters.
- **`HttpBodyTooLargeError`** — `{ maxBytes: number, reason: "declared" | "streamed", declaredBytes?: number }`. `declaredBytes` is set only for `"declared"`; a streamed overrun stops reading, so the full size is never known.
- **`HttpBodyDecodeError`** — `{ cause }`, the decoder's `TypeError`.

```ts
import { HttpBody } from "@effected/http";
import { Effect } from "effect";
import { HttpClient } from "effect/http";

const fetchManifest = (url: string) =>
  Effect.flatMap(HttpClient.get(url), (response) => HttpBody.readLimitedText(response, { maxBytes: "1 MiB" }));
```

## Traps

- **Check the status first.** The read does not look at the status: pipe the client through `HttpClient.filterStatusOk`, or check `response.status`, before reading.
- **An absent body fails as the stream does.** A response with no body (a `204`, a `HEAD`) fails with core's `HttpClientError`, reason `EmptyBodyError`, from `response.stream`; a present, empty body reads as no bytes.
- **The cap counts decoded bytes.** A client that decompresses (fetch does) yields decoded bytes, while `content-length` counts the bytes on the wire.
- **Keep a stream error through `HttpRedaction.cause`** (from `@effected/crypto`) if your own error keeps it: core's `HttpClientError` holds the live request, credentials included.
- **The name shadows core's `HttpBody`** (`effect/http`'s request-body constructors). In a module that builds request bodies too, import one under an alias.
