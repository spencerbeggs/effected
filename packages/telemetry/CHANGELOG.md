# @effected/telemetry

## 0.2.0

### Features

- First release. Helpers for Effect libraries that keep values away from a tracer and count subprocesses. `effect` is its only dependency, and it runs on Workers.

- `sealSpan`, placed inside a span, ends the span without its success value while the caller keeps it. Failures pass through. A span object that refuses the seal logs one warning per kind of span

- `veil`, `unveil`, `unveiled`, `mapCauseValues` and `catchCauseAlways` hide a span's success and errors and restore them outside it

- `observeSpawn`, `observeExit` and `observeExitStatus`, with the `SpawnInstruments` and `SpawnExitClass` types, record subprocess metrics on your own instruments

- `causeMessage` and `errorTypeOf` read an error's message and type without throwing [#1842][#1842]

```ts
import { sealSpan } from "@effected/telemetry";
import { Effect } from "effect";

const readToken = Effect.succeed("secret").pipe(sealSpan, Effect.withSpan("my.readToken"));
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.1.0

### Features

- First release. Helpers for Effect libraries that keep values away from a tracer and count subprocesses. `effect` is its only dependency, and it runs on Workers.

- `sealSpan`, placed inside a span, ends the span without its success value while the caller keeps it. Failures pass through. A span object that refuses the seal logs one warning per kind of span

- `veil`, `unveil`, `unveiled`, `mapCauseValues` and `catchCauseAlways` hide a span's success and errors and restore them outside it

- `observeSpawn`, `observeExit` and `observeExitStatus`, with the `SpawnInstruments` and `SpawnExitClass` types, record subprocess metrics on your own instruments

- `causeMessage` and `errorTypeOf` read an error's message and type without throwing [#1842][#1842]

```ts
import { sealSpan } from "@effected/telemetry";
import { Effect } from "effect";

const readToken = Effect.succeed("secret").pipe(sealSpan, Effect.withSpan("my.readToken"));
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842
