# @effected/http

[![npm](https://img.shields.io/npm/v/@effected%2Fhttp?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/http)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)

HTTP helpers for Effect v4's core `HttpClient`. `ResponseBody.readLimited` reads a response body whole but refuses one past a byte cap: a declared `content-length` over the cap is refused before anything is read, and the body stream stops as soon as it passes the cap. `HttpMetrics` records an outbound request count, duration and retry count on instruments you declare, and `HttpTracing.withoutPropagation` keeps a client from sending trace context to a third party. It has no `node:` import, so the same code runs on Node, Bun, Deno, browsers and Cloudflare Workers.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on
> stable Effect v4 and still in `0.x` development. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/http

Core's `HttpClientResponse` reads a body with `text`, `json` or `arrayBuffer`, whole and with no limit, so a third party that answers with a gigabyte gets a gigabyte held in memory. Core's `HttpIncomingMessage.MaxBodySize` bounds request bodies on the server side only; no client response reads it. Reach for this package when you fetch bytes you do not control: a JWKS, a checksum file, a download.

Core's client also writes `b3` and `traceparent` headers on every request while a tracer is live, which hand the receiving host your trace and span ids, and it records no metrics of its own. Reach for `HttpTracing` and `HttpMetrics` when a client talks to a third party and you want its requests counted.

## Install

```bash
npm install @effected/http effect
```

```bash
pnpm add @effected/http effect
```

On Node, requires Node.js >=24.11.0. `effect` v4 is the only peer, and the only runtime dependency is the pure `@effected/telemetry`. All `@effected/*` packages are ESM-only.

## Modules

The package is three modules, each a namespace of plain functions and types: `ResponseBody`, `HttpMetrics` and `HttpTracing`. Import them from the root, as below, or by subpath (`import * as ResponseBody from "@effected/http/ResponseBody"`). Rolldown drops the members you do not use either way. Under esbuild, import the subpath to leave them out of your bundle.

## Read a body under a cap

```ts
import { ResponseBody } from "@effected/http";
import { Effect } from "effect";
import { HttpClient } from "effect/http";

export const fetchKeys = (url: string) =>
  Effect.flatMap(HttpClient.get(url), (response) => ResponseBody.readLimitedText(response, { maxBytes: "1 MiB" }));
```

`maxBytes` is a core `ByteSize.Input`: a byte count, a `bigint`, a `ByteSize` or a string such as `"64 KiB"`. `ResponseBody.readLimited` answers the bytes as a `Uint8Array`; `ResponseBody.readLimitedText` decodes them as UTF-8 and fails with `ResponseBody.HttpBodyDecodeError` on a malformed sequence instead of substituting U+FFFD. Both take any core `HttpIncomingMessage`, so a server request works too, and both keep the message's own stream error (`HttpClientError` for a client response) in their error channel.

## Tell the refusals apart

```ts
import { ResponseBody } from "@effected/http";
import { Effect } from "effect";
import type { HttpClientResponse } from "effect/http";

export const describeChecksum = (response: HttpClientResponse.HttpClientResponse) =>
  ResponseBody.readLimited(response, { maxBytes: "64 KiB" }).pipe(
    Effect.map((bytes) => `read ${bytes.byteLength} bytes`),
    Effect.catchTag("HttpBodyTooLargeError", (error) =>
      Effect.succeed(
        error.reason === "declared"
          ? `refused unread: the server declared ${error.declaredBytes} bytes`
          : `stopped reading past ${error.maxBytes} bytes`,
      ),
    ),
  );
```

The error class is `ResponseBody.HttpBodyTooLargeError`. It carries `maxBytes` and a `reason`. `"declared"` means the `content-length` header named more than the cap, so not a byte was read, and `declaredBytes` holds what it named. `"streamed"` means the header was absent, malformed or understated and the body ran past the cap; reading stopped at the chunk that crossed it. A malformed `content-length` (anything but decimal digits) is ignored, and the streamed check still bounds the read.

## Count requests and keep trace context in

```ts
import { HttpMetrics, HttpTracing } from "@effected/http";
import { Effect, Metric } from "effect";
import { HttpClient } from "effect/http";

const requests = Metric.counter("myapp.http.requests", { attributes: { unit: "{request}" }, incremental: true });
const duration = Metric.histogram("myapp.http.duration", {
  attributes: { unit: "s" },
  boundaries: [0.01, 0.1, 1, 10],
});

export const thirdPartyClient = Effect.map(HttpClient.HttpClient, (client) =>
  HttpMetrics.instrument(HttpTracing.withoutPropagation(client), { requests, duration }),
);
```

`HttpMetrics.instrument` updates `requests` once per attempt, tagged `http.request.method` (`GET`, `POST` and the other standard methods, else `_OTHER`) and `status_class` (`2xx` to `5xx`, `error` for no complete response, `cancelled` for an interrupted attempt), and `duration` with the seconds until the response headers arrived. `HttpMetrics.instrumentWithBody` reads each body whole inside the attempt instead, so its duration includes the body. `HttpMetrics.countRetries` wraps an `Effect.retry` pipeline and counts each run after the first on a `retries` counter you add (`recordRetry` counts one by hand). `HttpTracing.withoutPropagation` turns core's `HttpClient.TracerPropagationEnabled` off for every request the client sends; the client span is still recorded locally.

## License

[MIT](./LICENSE)
