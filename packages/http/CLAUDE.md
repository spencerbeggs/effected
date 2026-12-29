# CLAUDE.md — @effected/http

HTTP helpers over core `effect/http` that every kit package shares. Bounded reads of a message body: `ResponseBody.readLimited` (bytes) and `ResponseBody.readLimitedText` (strict UTF-8) refuse a declared `content-length` over a byte cap before reading, stop the body stream at the cap, and fail with `ResponseBody.HttpBodyTooLargeError` (`maxBytes`, `reason: "declared" | "streamed"`, `declaredBytes`) or `ResponseBody.HttpBodyDecodeError`. It exists because core's client reads a body whole with no limit, and `HttpIncomingMessage.MaxBodySize` is read only on the server side. Also the outbound HTTP family's one recording rule, `HttpMetrics` (`instrument` to the response headers, `instrumentWithBody` through a buffered body, `countRetries`, `recordRetry`, `observeAttempt`, `methodTag`, `statusClass`) over instruments the caller declares (`HttpMetrics.Instruments`), and `HttpTracing.withoutPropagation`, the one propagation-off client: core ships no metrics and no combinator for `TracerPropagationEnabled`. Why they live here and not in a telemetry package: `@../../okf/decisions/outbound-http-helpers-in-http.md`.

**Design doc:** `@../../okf/modules/http.md` — load before changing behavior; it is the contract this package implements.

## Dependencies and IO

`effect` is the only peer. **One runtime dependency, `@effected/telemetry` (pure, for the span veil), and no `node:` import anywhere under `src/`** (`jwt` runs on Cloudflare workerd through it; `__test__/entrypoints.test.ts` walks every reachable module for a `node:` specifier). Nothing is required in `R`: a read takes the message and reads its own stream.

## Rules

- **Build on core, never beside it.** The streamed cap is core's `Stream.limitBytes` with a `Stream.fail` of the typed error as `onLimitReached`; the collect is `Stream.mkUint8Array`; the cap is a core `ByteSize.Input`. Never write a fold that counts chunks by hand.
- The `content-length` rule is core's internal `parseContentLength` (digits only, otherwise ignored), parsed as a `bigint`. A malformed header is ignored, never refused: the streamed cap still bounds the read.
- Reads take any `HttpIncomingMessage<E>` and keep its `E`; never narrow to `HttpClientResponse`.
- Record no body content, header value or URL on a span. The one attribute is `Attr.maxBytes`, and both reads are veiled (`SpanVeil.veil` from `@effected/telemetry`), so the span's exit holds neither the body nor the stream's live error. A new error of this package that holds either must not be added to the veil's pass-through list.
- `HttpMetrics` declares no instrument and opens no span: it records on the instruments it is handed, through `Metric.withAttributes(instruments.<role>, ...)`, which is the shape `pnpm spans:check` reads as the shared family's tag rule. Keep a tag value a closed literal set typed in this file (`MethodTag`, `StatusClass`), never a URL, host or status number.
- A change to the tag or outcome rule changes every consumer's telemetry (`github`, `github-actions`, `jwt`, `npm`, `runtimes`, `s3`, `sbom`): that is a minor with an upgrade-ledger entry, per the observability convention's Stability section.
- Each module is a namespace of plain functions and types (`import * as ResponseBody from "@effected/http/ResponseBody"`), never grouped into a class or an object. An error lives in the module that raises it. `index.ts` holds only the `export * as` lines.

```bash
pnpm vitest run packages/http        # from the repo root
pnpm build --filter @effected/http
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`). Bodies are served through `HttpClientResponse.fromWeb` over a web `Response`; a counted `ReadableStream` with `highWaterMark: 0` proves the read stops pulling at the cap.
