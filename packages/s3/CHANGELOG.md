# @effected/s3

## 0.5.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.5.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.4.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |

## 0.4.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.0 | 0.1.1 |

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |

## 0.4.1

### Refactoring

- S3 requests now record their telemetry through the shared `@effected/http` helpers. Span names, attributes and metrics are unchanged [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/http | dependency | added | — | 0.1.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.4.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.s3` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.s3.Module.operation`: `S3Client.put` is now `effected.s3.S3Client.put`. Span attributes and log annotations move to `effected.s3.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `bucket` is now `effected.s3.bucket`

- The object `key` and list `prefix` are no longer recorded: `effected.s3.key_length` and `effected.s3.prefix_length` record their lengths, so object names never reach a trace

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### Features

- New metrics `effected.s3.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.s3.http.duration` (seconds per attempt, until its response headers arrive) [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.3.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.7.0 | 0.8.0 |

## 0.2.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.6.0 | 0.7.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.1

### Maintenance

- Republish with no code changes, to confirm the package's npm trusted-publishing connection [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.1.0

### Features

#### Initial release

- `@effected/s3` is a minimal client for one bucket of an S3-compatible object store (AWS S3, Cloudflare R2, MinIO, DigitalOcean Spaces). It offers conditional `put`, `get`, `head`, `delete`, a strict `list` and a `listAll` stream. Requests are signed with `@effected/crypto`'s SigV4 over core `HttpClient`, `Digest` and `Mac` in `R`, with no `node:` import, so the same code runs on Node and Cloudflare Workers.

```ts
import { S3Client } from "@effected/s3";
import { Effect, Redacted, Schedule } from "effect";

// Bind the layer to a const: a layer factory mints a fresh layer per call.
const Archive = S3Client.layer({
  bucket: "build-webhooks",
  region: "auto", // R2
  endpoint: "https://<account>.r2.cloudflarestorage.com",
  credentials: {
    accessKeyId: Redacted.make("<access key id>"),
    secretAccessKey: Redacted.make("<secret access key>"),
  },
});

const archive = (key: string, json: string) =>
  Effect.gen(function* () {
    const s3 = yield* S3Client;
    return yield* s3.put(key, json, { ifNoneMatch: "*", contentType: "application/json" }).pipe(
      // A write that raced another one to the key was never decided: back off and retry.
      Effect.retry({
        while: (error) => error._tag === "S3ConditionalConflict",
        schedule: Schedule.exponential("100 millis"),
        times: 3,
      }),
      Effect.as("created" as const),
      // Somebody already wrote this key: exactly the redelivery case.
      Effect.catchTag("S3PreconditionFailed", () => Effect.succeed("exists" as const)),
    );
  });
```

- A listing never reads as empty by accident: an `<Error>` document on a `200` fails as `S3RequestFailed`, and a proxy's HTML page, an empty body or a page that lost entries fails as `S3MalformedResponse`

- Conditional operations are typed: `S3PreconditionFailed`, `S3ConditionalConflict` (a `409` `ConditionalRequestConflict`, to retry), `S3NotFound` and `S3NotModified`. A missing bucket, or a `404` from something that is not the store, is `S3RequestFailed` rather than "no such object". `head` has no body to tell these apart

- Caller input that cannot be sent fails as `S3InvalidRequest` before anything goes out, including a key, listing option or string body holding a lone UTF-16 surrogate (`malformed-unicode`)

- Causes are redacted, so no `authorization` header or session token survives in an error

- Bodies are read fully into memory, and a listing key XML 1.0 cannot carry fails the whole listing. [#1250][#1250]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.5.0 | 0.6.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250
