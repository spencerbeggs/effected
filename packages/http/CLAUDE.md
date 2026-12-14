# CLAUDE.md — @effected/http

Bounded reads of an HTTP message body over core `effect/http`: `ResponseBody.readLimited` (bytes) and `ResponseBody.readLimitedText` (strict UTF-8) refuse a declared `content-length` over a byte cap before reading, stop the body stream at the cap, and fail with `HttpBodyTooLargeError` (`maxBytes`, `reason: "declared" | "streamed"`, `declaredBytes`) or `HttpBodyDecodeError`. It exists because core's client reads a body whole with no limit, and `HttpIncomingMessage.MaxBodySize` is read only on the server side.

**Design doc:** `@../../okf/modules/http.md` — load before changing behavior; it is the contract this package implements.

## Tier: boundary

`effect` is the only peer. **No runtime dependencies and no `node:` import anywhere under `src/`** (`jwt` runs on Cloudflare workerd through it; `__test__/entrypoints.test.ts` walks every reachable module for a `node:` specifier). Nothing is required in `R`: a read takes the message and reads its own stream.

## Rules

- **Build on core, never beside it.** The streamed cap is core's `Stream.limitBytes` with a `Stream.fail` of the typed error as `onLimitReached`; the collect is `Stream.mkUint8Array`; the cap is a core `ByteSize.Input`. Never write a fold that counts chunks by hand.
- The `content-length` rule is core's internal `parseContentLength` (digits only, otherwise ignored), parsed as a `bigint`. A malformed header is ignored, never refused: the streamed cap still bounds the read.
- Reads take any `HttpIncomingMessage<E>` and keep its `E`; never narrow to `HttpClientResponse`.
- Record no body content, header value or URL on a span. The one attribute is `Attr.maxBytes`.
- Module-per-concept: one exported concept per `src/<Concept>.ts`, engines in `src/internal/`, only `index.ts` re-exports. Grouped statics are classes, never `as const` objects.

```bash
pnpm vitest run packages/http        # from the repo root
pnpm build --filter @effected/http
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`). Bodies are served through `HttpClientResponse.fromWeb` over a web `Response`; a counted `ReadableStream` with `highWaterMark: 0` proves the read stops pulling at the cap.
