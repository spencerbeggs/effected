---
id: "0062"
title: "telemetry: one namespace per module, sealSpan is SpanSeal.seal, causeMessage is CauseMessage.fromUnknown and errorTypeOf is ErrorType.fromCause"
kind: breaking
shows: typed
applies:
  "@effected/telemetry": ">=0.2.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(sealSpan|causeMessage|errorTypeOf|veil|unveil|unveiled|catchCauseAlways|mapCauseValues|observeSpawn|observeExit|observeExitStatus|SpawnExitClass|SpawnInstruments)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/telemetry[\"']", "^[[:space:]]*(type[[:space:]]+)?(sealSpan|errorTypeOf|observeExitStatus|catchCauseAlways|mapCauseValues|SpawnExitClass|SpawnInstruments)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/telemetry[\"'].*)?$"]
exclude: ["*.md"]
---

- `@effected/telemetry` now exports five namespaces in place of a flat list: `CauseMessage`, `ErrorType`, `SpanSeal`, `SpanVeil` and `SpawnMetrics`. Each is also a subpath, such as `import * as SpanSeal from "@effected/telemetry/SpanSeal"`. The root exports the same five names. Check them against the installed `.d.ts`.
- Rewrite each named import of a function or type from the package as a namespace import, and each use as a member of it. A function passed without being called changes too, as in `Effect.fn("name")(body, SpanSeal.seal)`, and a shorthand property `{ sealSpan }` becomes `{ sealSpan: SpanSeal.seal }`.
- Where another entry names one of the old functions, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- An import of `causeMessage`, `veil`, `unveil`, `unveiled`, `observeSpawn` or `observeExit` on its own line of a multi-line import is not found by the search. Let the typecheck report it.
- Rename:

| Was | Is |
| --- | --- |
| `sealSpan` | `SpanSeal.seal` |
| `causeMessage` | `CauseMessage.fromUnknown` |
| `errorTypeOf` | `ErrorType.fromCause` |
| `veil` | `SpanVeil.veil` |
| `unveil` | `SpanVeil.unveil` |
| `unveiled` | `SpanVeil.unveiled` |
| `catchCauseAlways` | `SpanVeil.catchCauseAlways` |
| `mapCauseValues` | `SpanVeil.mapCauseValues` |
| `observeSpawn` | `SpawnMetrics.observeSpawn` |
| `observeExit` | `SpawnMetrics.observeExit` |
| `observeExitStatus` | `SpawnMetrics.observeExitStatus` |
| `SpawnExitClass` | `SpawnMetrics.ExitClass` |
| `SpawnInstruments` | `SpawnMetrics.Instruments` |
