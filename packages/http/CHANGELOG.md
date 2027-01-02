# @effected/http

## 0.1.5

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.1.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.1.3

### Bug Fixes

- **Security:** the `ResponseBody.readLimited` and `readLimitedText` spans no longer end with the response body or, on failure, with an error holding the request's `authorization` header. A failed span names only the error's tag and its reason's tag. The caller still receives the original body and error [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

[#1842][#1842]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.1.2

### Documentation

- `HttpTracing.withoutPropagation` says that a `retry` inside the client it wraps repeats the finished request, and does not run the request's own effect again
- `ResponseBody.readLimited` says that a `"declared"` refusal leaves the response open, and how to end it [#1797][#1797]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.1.1

### Maintenance

- Re-release with no code change, to publish through npm's OIDC trusted publishing and confirm the package's claim

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.0

### Features

- First release of `@effected/http`: helpers for Effect v4's core `HttpClient` that run on any runtime, with no `node:` import and no runtime dependency beyond `effect`.

#### Size-capped body reads

- Core reads a response body whole and with no limit. `ResponseBody.readLimited` and `ResponseBody.readLimitedText` refuse a body past a byte cap: a declared `content-length` over the cap is refused before anything is read, and the stream stops once it passes the cap. A malformed `content-length` is ignored and the streamed cap still applies. `readLimitedText` decodes UTF-8 and fails on a malformed sequence instead of substituting U+FFFD.

```ts
import { ResponseBody } from "@effected/http";
import { Effect } from "effect";
import { HttpClient } from "effect/http";

export const fetchKeys = (url: string) =>
  Effect.flatMap(HttpClient.get(url), (response) => ResponseBody.readLimitedText(response, { maxBytes: "1 MiB" }));
```

- The refusals are typed. `HttpBodyTooLargeError` carries `maxBytes` and a `reason` of `"declared"` or `"streamed"`, and `HttpBodyDecodeError` reports a body that is not valid UTF-8.

#### Outbound HTTP metrics and trace isolation

- `HttpMetrics.instrument` records a request count and a duration per attempt on instruments you declare, tagged by method and status class. `instrumentWithBody` reads each body inside the attempt so the duration includes it
- `HttpMetrics.countRetries` and `recordRetry` count retries; `methodTag`, `statusClass` and `observeAttempt` are the building blocks
- `HttpTracing.withoutPropagation` keeps a client from sending `b3` and `traceparent` headers to a third party while still recording its client span locally [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | added | — | ~4.2.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716
