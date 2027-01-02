# @effected/engine

## 0.26.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.26.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.26.0

### Breaking Changes

#### A carrier's tracer no longer receives live values

- `ProcessTelemetry.make` now strips the exit each span ends with before your tracer sees it, for every span, whichever library opened it. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag. An exit that is only an interruption is unchanged, and so is what core's OTLP exporter sends.

- A span ends with its effect's exit, so a tracer that recorded exits could keep a token, a file's text, or the request headers of a failed HTTP call.

- **Migration:** a tracer wired through a carrier can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` as a carrier's telemetry sees the stripped exits.

#### `TelemetryRedaction` drops success values

- A successful span that passes through `TelemetryRedaction.layer` or `TelemetryRedaction.tracer` now ends with no value.

- **Migration:** code that read a span's result from such a tracer must record it as an attribute where the span is opened.

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

- `TelemetryRedaction.withoutValues(layer)` applies the same stripping to a tracer you install without a carrier. A tracer that `TelemetryRedaction` already wraps is left alone, so your redactor still reads the program's own error

### Bug Fixes

- `TelemetryRedaction.layer` and `TelemetryRedaction.tracer` now keep the tag of an error's `reason`, so core's exporters still send `effect.error.reason` [#1829][#1829]

### Refactoring

- `UntrustedText` takes its code-point tables from `TerminalText` in `@effected/source`, with no change in behaviour [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | added | — | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

[#1841][#1841]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.25.0

### Features

#### Locate hidden characters with `UntrustedText.hazards`

- `UntrustedText.hazards(text)` lists every code point that `UntrustedText.line` would remove or replace, for a check that refuses such text instead of cleaning it. Each entry has the UTF-16 `offset` and `length` in the original text, the `codePoint`, its `kind`, and whether `UntrustedText.verbatim` removes it too.

- The kinds separate bidi overrides, TAG characters and the marks honest prose holds, so a check can allow the last:

```ts
const ORTHOGRAPHIC = new Set(["bidi-mark", "joiner", "variation-selector"]);
const refused = UntrustedText.hazards(title).filter((hazard) => !ORTHOGRAPHIC.has(hazard.kind));
```

- A joiner inside a Persian word or an emoji sequence is never reported. Leave out `private-use` too where icon-font glyphs are welcome. White space that `line` only folds, and text its `limit` cuts off, are not reported either.

#### Quote a refused value with `UntrustedText.marked`

- `UntrustedText.marked(text, select?)` writes hazards as `<U+202E>` markers and keeps everything else as given. `marked(key, (hazard) => hazard.verbatim)` marks exactly what `verbatim` removes.

#### Cut without breaking a marker with `UntrustedText.cutAt`

- `UntrustedText.cutAt(text, limit)` is the offset to slice at so that neither a surrogate pair nor a marker is split. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.24.1

### Performance

- `UntrustedText.block` and `UntrustedText.revealed` with `invisible: "keep"` take less time and memory on text holding many revealed controls or space look-alikes. Repeats of one character share a single marker span [#1744][#1744]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.24.0

### Features

- `ErrorText.withOutput` renders a failure as text with the output its error chose to keep off `message`: the value's own `messageWithOutput()` when it offers one (`GitCommandError`, `SigningFailedError`, `CommandFailedError`, `LspTestFailure`), otherwise `ErrorText.describe`. It reads the method by shape, so the kit names none of those classes, and an `Effect` `Cause` or `Exit` is read failure by failure. The output is not sanitised: show it only where the caller chose to put it

### Documentation

- `ProcessGuard`'s `"signal"` crash-injection TSDoc says the listener is installed before `load` is called, so a test needs only to send the signal after its handshake [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.23.0

### Breaking Changes

#### `ProcessGuardHost.on` has a `SIGUSR2` overload

- `ProcessGuardHost` gains a third `on` overload, `on(event: "SIGUSR2", listener: () => void): unknown`, which `injectCrash` uses when its `at` is `"signal"`. `process` satisfies it as it is.

- **Migration:** a hand-written host double typed as `ProcessGuardHost` must accept the `"SIGUSR2"` event in its `on`. A double that records `(event, listener)` pairs with a loose signature needs no change.

### Features

#### `injectCrash` can fire on a signal

- `ProcessGuard.run`'s `injectCrash` accepts `at: "signal"` beside `"load"` and `"connected"`. It installs a `SIGUSR2` listener and raises the injected crash synchronously each time the process receives the signal, so a test chooses the moment: after the server has answered a request whose span has ended, say, with `process.kill(pid, "SIGUSR2")`. A crash the policy exits on after connect then runs the `useBeforeExit` flush end to end, and one the policy only logs leaves the server serving for the next signal. POSIX only: Windows has no `SIGUSR2`.

- `parseInjectCrash` reads the same value from `signal:<kind>`, for example `signal:uncaughtException`. No other `at` listens for a signal. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.22.0

### Features

#### `TelemetryRedaction`

- Core's OTLP tracer exports a failed span's error message as its status message and as an `exception` event, with the stack trace. Core's OTLP logger exports the same for a log line that carries a cause. Those messages often name an absolute path, such as a config file or a repository root, and a stack trace names the install location. `TelemetryRedaction.layer` wraps the telemetry layer you hand a carrier and rewrites each error before an exporter reads it. By default it exports the error's name alone.

```ts
import { CliRuntime } from "@effected/cli-kit"
import { TelemetryRedaction } from "@effected/kit"
import type { Effect, Layer } from "effect"

declare const program: Effect.Effect<void>
declare const platform: Layer.Layer<never>
// The application's exporter: core's `Otlp.layerFromConfig` over an `HttpClient`, say.
declare const exporter: Layer.Layer<never>

CliRuntime.main(program, { platform, telemetry: TelemetryRedaction.layer(exporter) })
```

- Pass `{ failure }` to rewrite the name, message and stack yourself. The redactor runs once per error, and one that throws exports the name alone.

- A successful span, an interrupted one, and everything else the tracer reads (names, parents, attributes, events, links, timing, sampling) pass through untouched

- Only the loggers the layer adds are rewritten: the carrier's own logger keeps the full cause. A layer that adds no logger provides none. Core's `Logger.tracerLogger` writes a line logged inside a span onto that span as an event with the cause printed into `effect.cause`; the tracer rewrites that attribute through the redactor, so the event is exported redacted wherever the logger is installed. A logger of your own that writes the cause under another attribute is not recognised

- A log line's own message is not rewritten, so log a cause as its own argument (`Effect.logError("text", cause)`), never inside the message

- `TelemetryRedaction.tracer` wraps a tracer instead of a layer, `TelemetryRedaction.cause` rewrites a cause the way the exporting loggers see it, and `TelemetryRedaction.nameOnly` is the default redactor

- `TelemetryRedaction.current` reads the redactor in force, and `TelemetryRedaction.exportAs` sets what the layer's loggers export for a log line in place of its own message: for a carrier that logs a report built from a failure

- The `TelemetryFailure`, `TelemetryFailureReplacement`, `TelemetryRedactionOptions` and `TelemetryRedactor` types are exported

#### `loggers` on `ProcessTelemetryOptions`

- `ProcessTelemetry.make` builds the telemetry layer on a runtime of its own, outside the server's program. A logger that layer adds by merging with the installed ones, as core's OTLP logger does by default, therefore merges with Effect's default loggers and never the server's. Provided to the program, that set replaces the server's own: a server that installs `Logger.layer([Logger.consolePretty()])` loses its logger once `OTEL_LOGS_EXPORTER=otlp` is set, and the tracer logger turns each line logged inside a span into a span event.

- Pass the server's loggers as `loggers` and the layer's set is those loggers plus the ones it adds. Omitted, the layer builds over Effect's default loggers as before, and a layer that adds no logger leaves the server's set in force either way.

### Documentation

- `ProcessTelemetry.layer` documents that a build failure fails the server's start, and that core's `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse. To serve without export instead, recover in the layer you pass with `Layer.catchCause`, falling back to `OtlpExporter.layerFlusher` [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.21.0

### Features

#### `ProcessTelemetry`: one telemetry build for any stdio server and its crash guard

- `ProcessTelemetry.make({ layer, flush })` shares one build of an application's telemetry layer between a server's program and `ProcessGuard`'s crash flush. Provide its `layer` beneath everything that emits spans, and pass its `beforeExit` to `guard.useBeforeExit`. A Language Server on `@effected/lsp`, or any server under `ProcessGuard.run`, now gets what an MCP server had through `McpTelemetry`:

- The exporter is built once, so the crash flush drains the exporter the server's spans went to

- The exporter's own logs go to stderr during build, flush and release, never onto the protocol's stdout

- `beforeExit` never builds the layer, never releases it and never rejects

- A second build of the layer dies with a defect naming `make`

```ts
const telemetry = ProcessTelemetry.make({ layer: Telemetry, flush })

await ProcessGuard.run({
  label: "my-lsp",
  host: process,
  load: async (guard) => {
    guard.useBeforeExit(telemetry.beforeExit)
    NodeRuntime.runMain(LspStdio.launch(serve.pipe(Effect.provide(telemetry.layer))), {
      teardown: LspStdio.teardown(process),
    })
    guard.markConnected()
  },
})
```

#### `TraceLevel`: the trace level from an environment variable, for every entry point

- `TraceLevel.layerFromEnv("MY_TRACE_LEVEL")` sets `Tracer.MinimumTraceLevel` from the variable, so an MCP server and a Language Server read the same variable a CLI reads through `CliRuntime.main`'s `env.trace.envVar`, with the same meaning.

- Accepted spellings, in any case: `all`, `trace`, `debug`, `info`, `warn` or `warning`, `error`, `fatal`, `none`

- Unset or empty leaves the ambient level

- A value that is not a level is ignored, with one warning on stderr

- `TraceLevel.parse`, `TraceLevel.spellings` and `TraceLevel.read` expose the pieces [#1598][#1598]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.20.0

### Features

#### More ways to treat untrusted text

- `UntrustedText.line` takes `whitespace: "preserve"` to keep a line's inner spacing, and `invisible`, `escapes` and `spaces` options that choose to remove, reveal or keep invisible characters, escape sequences and non-ASCII spaces
- `UntrustedText.block` sanitises multi-line text under the same options
- `UntrustedText.revealed` returns the kept text and each reveal marker as separate spans, so a renderer can paint the markers
- `UntrustedText.marker(codePoint)` gives the marker text, `<U+202E>`, for one code point [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.19.0

### Features

#### `UntrustedText`

- A new `UntrustedText` module renders text from outside the process into one safe line. `UntrustedText.line` bounds and cleans a value for display, `UntrustedText.verbatim` keeps it exact, and character-class predicates classify the characters it removes.

- Closes #1566, with the `@effected/mcp-kit` change. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.18.0

### Breaking Changes

#### `ProcessGuardControl.useBeforeExit`

- `ProcessGuardControl` has a new required member, `useBeforeExit(next: () => Promise<void>)`. It registers a hook the guard runs once before it exits on an uncaught exception or unhandled rejection, so an application can flush its telemetry. The process keeps serving until the hook settles or 2 seconds pass; a hook that rejects or times out writes one line to stderr and the exit proceeds.

- **Migration:** a hand-written `ProcessGuardControl` implementation, such as a test double, must add `useBeforeExit`. Code that only receives the control from the kit needs no change.

#### Span name carries the `effected.kit` prefix

- `Exclusive.run` is now `effected.kit.Exclusive.run`. Update any dashboard, alert or test that matches the old name.

### Features

- The guard's host accepts an optional `setTimer`, so the before-exit bound can be driven by a test clock [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.17.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Features

- `@effected/kit/node` ships `StdoutDivert`: `install(process, { to })` sends every stdout write, `console.log` included, to another sink for the life of the process and hands back the original writer for the protocol payload; `scoped` restores when its scope closes and logs what it caught; `buffer()` collects the diverted bytes (#1509). A diverted write always reports success, so a pipe into the diverted stdout never waits for a `drain` the sink would raise on another stream.

## 0.16.0

### Breaking Changes

- `ErrorText.describe` and `ErrorText.of` render more shapes, so text that callers matched on changes:

- A `Cause` renders by its reasons

- An `Exit` renders like its `Cause`; a success renders as `succeeded` or `succeeded: <value>`

- A tagged error with no message renders as its `_tag`

- `@effected/cli-kit`'s `Fmt.describe` and `Fmt.errorText` delegate to it, so their output changes the same way.

## 0.15.0

### Features

- `DurationWords.format` writes a duration in words, such as `2 hours 30 minutes`, so a library with no CLI dependency can phrase a timeout the way a CLI does. It is the function previously implemented as `Fmt.durationWords` in `@effected/cli-kit`, with the same `parts` and `smallest` options.

```ts
import { DurationWords } from "@effected/kit";
import { Duration } from "effect";

DurationWords.format(Duration.minutes(150)); // "2 hours 30 minutes"
DurationWords.format("90 seconds", { parts: 1 }); // "1 minute"
```

## 0.14.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.13.0

### Features

- `PathContainment` checks that a resolved path stays inside a root directory, so callers can reject traversal outside it with one reusable primitive. [#1233][#1233]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

## 0.12.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.11.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.10.0

### Features

- `ErrorText` (`describe`, `causeMessage` and `of`) is the never-throwing error-text rendering that used to live in `@effected/cli`. `of` is the `causeMessage ?? describe` fallback. `cli` and `mcp` both build on it now (#1141). [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.9.0

### Features

- `Exclusive` runs a handler under a one-permit, uninterruptible-once-started gate with a required timeout. `Exclusive.promise` takes `abandon: true` for a promise that ignores its abort signal; the default aborts and awaits.
- `ProcessScope` (`chdir`, `env`) restores process state on every exit.
- `LaunchContext.usable` and `LaunchContext.resolve` share one guard that rejects empty and unsubstituted `${…}` values.
- `withDistribution` and `withDistributionVersion` wrap a hand-wired program with the distribution carrier. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.8.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.7.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.6.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.4.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.4.0

### Features

#### `@effected/engine/guard`

- A new subpath with no runtime imports exports `ProcessGuard`, a transport-neutral guard for `uncaughtException` and `unhandledRejection` in a long-running process such as a stdio server. `ProcessGuard.run` installs the listeners before the server's module graph loads, then awaits `load(guard)`. `load` calls `guard.markConnected()` once the server is serving. From then on, the `"exitBeforeConnect"` policy logs a stray error and keeps going instead of exiting. A rejected `load` reports `startup failed` and exits 1.

- `ProcessGuard.parseInjectCrash(value)` parses the `<at>:<kind>` crash-injection grammar a launcher reads from a test-only environment variable. Any value outside that grammar, or no value, returns `undefined`.

- The supporting types are `ProcessGuardHost`, `ProcessGuardPolicy`, `ProcessGuardInjection`, `ProcessGuardControl` and `ProcessGuardOptions`. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.3.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.2.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.1.0

### Features

- First release. `@effected/engine` is platform-free primitives shared by every front end (CLI, MCP, LSP, ...) of an Effect v4 tool — `effect` is its only dependency, and there is no `process` or `node:` read anywhere in it.

#### Carrier distribution identity

- `Distribution` — a `Schema.Struct` (`{ name, version }`) identifying the carrier package a tool's bins were installed through.
- `DistributionField` — `Schema.NullOr(Distribution)`, the shape of a `distribution` field in a machine-readable envelope: `null` for a direct install.
- `CurrentDistribution` — a `Context.Reference<Option.Option<Distribution>>`, so it is readable anywhere without appearing in `R` and defaults to `Option.none()` for a direct install. A front end's `main` provides it once, at the top of the program.
- `distributionSuffix(distribution)` — renders the `  via <name> <version> ` suffix a `--version` line or startup log appends, or `""` for a direct install.

#### Remediation

- `Remediation` — a `Schema.Struct` (`{ hint, suggestedTool?, suggestedArgs? }`) describing what a caller, usually an agent, should do after a failure.

#### Launch context

- `LaunchContext.projectDir(input)` — resolves where a tool launched by an agent host should treat as its project: the first usable positional argument, then the first usable environment variable in a given key order, then the working directory. A value counting as "usable" is non-empty after trimming and carries no unsubstituted `${VAR}` placeholder — the bug this replaces, since Claude Code passes `${CLAUDE_PROJECT_DIR}` through unsubstituted on some launch paths.
- `LaunchContext.isUnsubstituted(value)` — the placeholder check on its own.
- `ProjectDirInput` — the input shape (`argv?`, `env`, `keys`, `cwd`); nothing reads `process` directly, so the resolution rule stays shared and testable. [#821][#821]

```ts
import { CurrentDistribution, distributionSuffix, LaunchContext } from "@effected/engine";
import { Effect, Option } from "effect";

const projectDir = LaunchContext.projectDir({
	argv: positionals,
	env: process.env,
	keys: ["MY_TOOL_PROJECT_DIR", "CLAUDE_PROJECT_DIR"],
	cwd: process.cwd(),
});

const program = Effect.gen(function* () {
	const distribution = yield* CurrentDistribution;
	yield* Effect.log(`my-tool v1.0.0${distributionSuffix(distribution)}`);
});
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821
