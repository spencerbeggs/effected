# @effected/telemetry

## 0.1.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.1.1

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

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
