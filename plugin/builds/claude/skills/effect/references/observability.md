# Effect v4 observability

Every Effect-core name below exists in the Effect source, and every claimed
absence is absent there; core's own OTLP exporters (`effect/observability`) are
held to the same standard. This page names no `@effect/opentelemetry` member;
verify any you use against the installed package. When an API is not listed
here, confirm it against the source or a type-checked probe before writing code.
Module routing (what `Tracer`, `Logger`, `References` are) lives in
[module index](module-index.md).

## The house rule (this is the whole point)

> Observability is composed **once, at the infrastructure/edge layer**. Domain
> operations stay telemetry-agnostic. Libraries never import an exporter —
> neither `effect/observability` nor `@effect/opentelemetry`.

The official Effect observability guide endorses this exactly: "business code
stays observability-agnostic; OpenTelemetry is introduced at the infrastructure
layer, not inside domain operations." Our pure libraries (semver, jsonc,
yaml) are a *specialization* of that guide, not a deviation.

**Our specialization for pure parser and engine libraries:** instrument
**public fallible boundaries only** with named `Effect.fn` spans.
**No per-node / hot-path spans.** No metrics on internal helpers. Apps compose an
exporter (core's `Otlp` layers) at their edge and get traces/metrics/logs from the
library for free — because the library only emits named spans at the operations
a user actually calls.

**Coverage is uniform, not selective.** "Boundaries only" is a ceiling (don't go
below the public boundary), not a filter for picking the interesting ones. Every
public fallible method of a service gets a named span — if one is traced, all of
them are. Partial coverage is worse than none: a user tracing their app sees one
method light up but not its equally-public siblings and reasonably concludes
those never ran or cannot fail. The blind spot reads as signal.

## Tracing — `Effect.fn` is the v4 idiom

Span names:

- **A package in the `@effected` kit names its spans `effected.<pkg>.<Module>.<operation>`**, such as
  `effected.yaml.Yaml.parse`. `<pkg>` is the package directory, with each hyphen written as an underscore.
- **Any other code, application or library, names its spans `Module.operation`**, such as `User.sync`, and never
  takes the `effected.` prefix. The prefix marks the kit boundary in a trace.

`Effect.fn`, `Effect.fnUntraced`, `Effect.withSpan`, `Effect.withSpanScoped`,
`Effect.withParentSpan`, `Effect.annotateCurrentSpan`, `Effect.withLogSpan` — all
still exported from `Effect.ts`.

### A span ends with the value its effect produced

A span ends with the exit of the effect it wraps, so a tracer that records or
serializes exits is handed the success value, whatever attributes you set. **A
library span that can end with data applies `SpanSeal.seal`** from
[`@effected/telemetry`](../../effected-packages/references/telemetry.md), last
inside the span. Every span in the kit does. The caller keeps the value, and a
failure still reaches the span:

```ts
import * as SpanSeal from "@effected/telemetry/SpanSeal"
import { Effect } from "effect"

const load = Effect.fn("Session.load")(function* (id: string) {
  return yield* readSession(id)
}, SpanSeal.seal)

const current = readCurrent.pipe(SpanSeal.seal, Effect.withSpan("Session.current"))
```

Where an error can hold a secret, a response body or a child's output, apply
`SpanVeil.veil` inside the span and `SpanVeil.unveil` outside it instead: a seal hides no error.

### A context captured inside a span carries the span

A span puts two keys in the fiber's context: `Tracer.ParentSpan`, the span
itself, and `References.CurrentStackFrame`, the frame a failure's rendering
reads. `Effect.context<R>()` answers every key the context holds, so a service
built once inside a span captures both. When it later runs each call with
`Effect.provideContext(captured)`, the captured keys override the caller's.
Every later span parents under the span the service was built in, and a later
failure's `Cause.pretty` names that span instead of the caller's. Nothing
fails. The trace is wrong, and only a test that asserts a span's parent shows
it.

Capture one of two shapes, and choose knowing what each freezes for the later
steps:

| Shape | Capture | Frozen at build time | Read from each call |
| :-- | :-- | :-- | :-- |
| Allowlist | `Context.pick(Store, Cache)(services)` | exactly the keys you name | everything else: the span, the stack frame, loggers, log level, every other reference |
| Denylist | `Context.omit(Tracer.ParentSpan, References.CurrentStackFrame)(services)` | every other key set when it was built: the Clock, `References.CurrentLoggers`, `References.MinimumLogLevel`, log annotations, every reference and service | the span and the stack frame |

- **Pick an allowlist when a caller may set a reference per call**, such as a
  log level, a retry policy, an override scoped with `Effect.provideService`,
  or a test's `TestClock`. Under a denylist the build-time value wins and the
  caller's is silently ignored. Name every service the steps need: one you
  leave out stays in the step's `R`, where the compiler shows it.
- **Pick a denylist when the service must behave as it was built**, whatever
  the caller sets, and only the trace should follow the caller.
- **Omit both span keys.** `Context.omit(Tracer.ParentSpan)` alone fixes the
  parent, but a later failure still renders its stack through the build-time
  span.
- **A reference still at its default when the service was built is in no
  context**, so the caller's value reads through under either shape.

```ts
import { Context, Effect, References, Tracer } from "effect"

const make = Effect.gen(function* () {
  const services = Context.omit(Tracer.ParentSpan, References.CurrentStackFrame)(
    yield* Effect.context<Store>()
  )
  return {
    // Spans here parent under the caller's span, not the one `make` ran in.
    run: (job: Job) => runJob(job).pipe(Effect.provideContext(services))
  }
})
```

A test proves it by building inside one span, calling inside another, and
asserting that no span the call opened has the build span among its ancestors.
Capture with `SpanCapture.run` from `@effected/plugin/testing` and check each
such span with
`assert.notInclude(SpanCapture.ancestorNames(spans, span), "Build")`, where
`Build` names the span the service was built in, rather
than walking `parent` by name, which confuses two spans of one name
([the helper](../../effected-packages/references/plugin.md#test-helpers-effectedplugintesting)).

```ts
import * as SpanSeal from "@effected/telemetry/SpanSeal"
import { Effect } from "effect"

// Named span — the default at PUBLIC FALLIBLE boundaries. This is the kit's own
// Yaml.parse, so it carries the prefix; your code names it Module.operation.
const parse = Effect.fn("effected.yaml.Yaml.parse")(function* (input: string) {
  yield* Effect.annotateCurrentSpan({ length: input.length }) // stable IDs / small values ONLY
  return yield* runEngine(input)
}, SpanSeal.seal)

// Bare Effect.fn (NO name) — the guide's middle ground: keeps stack frames for
// better traces WITHOUT emitting a named span. Use for reusable internal ops
// where you want stack-frame ergonomics but not span identity.
const normalize = Effect.fn(function* (raw: string) {
  return raw.trim()
})

// fnUntraced — measured hot low-level internals ONLY; throws away observability.
const tightHelper = Effect.fnUntraced(function* (x: string) {
  return x
})
```

Draw the line by *purpose*: **named span = tracing identity** (public fallible
boundary only); **bare `Effect.fn` = stack-frame ergonomics** (fine internally);
**`fnUntraced` = hot path, no frames**. "Boundaries only" governs *named* spans —
it does not forbid bare `Effect.fn` inside an engine.

**Pure `Result`-returning siblings of a spanned boundary carry no span** — the
kit's Result-parity rule. A public boundary with `R = never`, no async step and
no IO exposes a pure `*Result` primitive (never `*Sync`), and the spanned Effect
variant is defined in terms of it. Before you add, review or span a sync twin,
load [result-parity.md](observability/result-parity.md): it has the scope test, why
`*Sync` is the wrong name, the adapter carve-out and the three review findings.
Wrapping the twin in a span "for uniform coverage" is itself a finding.

Explicit / nested / edge spans:

```ts
const sync = Effect.fn("User.sync")(function* (id: string) {
  const p = yield* fetchProfile(id).pipe(Effect.withSpan("fetchProfile"))
  return yield* persist(p).pipe(Effect.withSpan("persist"))
})
// withSpanScoped   → span open for a Scope's lifetime (resource / streaming ops)
// withParentSpan   → continue an externally-created parent span (framework edge only)
// annotateCurrentSpan({ key }) → stable IDs / small structured values; never
//                    giant payloads, secrets, or noisy transient data
```

**The tracer has two spellings.** `References.Tracer` and
`References.DisablePropagation` are the `Tracer` module's own values exported a
second time, so a scan for tracer use greps both `Tracer.` and `References.`
([fiber-local-state.md](idioms/fiber-local-state.md) lists the aliases).

## Structured logging

`Effect.log`, `logTrace`, `logDebug`, `logInfo`, `logWarning`, `logError`,
`logFatal`, `annotateLogs` — all still exported. They flow through the
current fiber: span context, annotations, and log spans attach automatically.

```ts
yield* Effect.logInfo("starting sync", { userId })   // structured 2nd arg — verified
// Logical label without a full tracing span:
const program = Effect.logInfo("starting sync").pipe(Effect.withLogSpan("user-sync"))
```

Guide rules: log at business boundaries, not every helper; structured values over
concatenated strings; high-signal only; no duplicate logs at every layer. Rely on
spans plus a few well-placed logs. For libraries this means: don't scatter logs
through the engine — a public boundary may log, the hot path does not.

### Custom loggers — format with `Logger.make`, route with `withConsoleLog`

Keep **formatting** and **routing** as two loggers: `Logger.make` renders, and
`Logger.withConsoleLog` / `withConsoleError` route through the `Console`
service. **Never write the routing by hand** with
`o.fiber.getRef(Console.Console).log(...)`; it duplicates core and drifts from
it. Reuse a logger inside another by calling `inner.log(options)`.

```ts
const format = Logger.make((o) => `${o.logLevel}: ${String(o.message)}`)   // Logger<unknown, string>
program.pipe(Effect.provide(Logger.layer([Logger.withConsoleLog(format)])))
```

Before you write a custom logger, or assert on log output in a test, load
[custom-loggers.md](observability/custom-loggers.md): it shows the built-in
`console*` loggers are this same composition, `Logger.map` for post-processing,
and exactly what `TestConsole` captures from each route.

## Metrics

The `Metric` surface: `counter`, `gauge`, `histogram`, `frequency`,
`summary`, `timer`, `withAttributes`, `withConstantInput`, `linearBoundaries`,
`exponentialBoundaries`, `boundariesFromIterable` — all exported from
`Metric.ts`.

```ts
import { Effect, Metric } from "effect"

const requests = Metric.counter("user_load_requests").pipe(
  Metric.withConstantInput(1)
)

// Attach a metric at a boundary via Effect.track — the post-processing arg to
// Effect.fn. Verified: Effect.fn("name")(gen, Effect.track(metric)) typechecks and runs.
const loadUser = Effect.fn("loadUser")(
  function* (userId: string) {
    return { id: userId }
  },
  Effect.track(requests)
)
```

**Names that are easy to reach for and do not exist** (each absence verified
absent in the source):

- There is no `Metric.tagged` / `Metric.taggedWithLabels`. Use
  `Metric.withAttributes({ ... })`; ambient attributes ride on
  `Metric.CurrentMetricAttributes` (`Metric.ts:1624`) — a **`Context.Reference`**,
  and there is no `FiberRef`, so read and scope it the way [idioms](idioms.md)
  describes for any reference: `yield*` it to read, `Effect.provideService` to
  scope a value.
- Histogram boundaries: `Metric.linearBoundaries`, `Metric.exponentialBoundaries`,
  `Metric.boundariesFromIterable` — there is no `MetricBoundaries.*` module on the
  `Metric` surface. `Metric.timer` exists; `timerWithBoundaries` does not.
- `Effect.track` bolts a metric onto an effect / `Effect.fn`.

Facts that shape an instrument:

- **Metric attribute values are strings.** `Metric.withAttributes` takes a
  `Metric.AttributeSet`, a record of string to string. Write `"true"`, not `true`.
- **The unit is a `unit` attribute.** `Metric` has no unit option. Declare
  `attributes: { unit: "s" }` on the instrument, and core's OTLP exporter reads it
  as the unit. Keep the unit out of the name.
- **A counter can be declared incremental:** `Metric.counter(name, { incremental: true })`
  ignores a negative update.
- **A test isolates metrics with a fresh registry:**
  `Effect.provideService(program, Metric.MetricRegistry, new Map())`. The default
  registry is shared by every context that provides none.

Guide rule: metrics belong on **boundaries** — endpoint/queue/job handlers,
repository ops, external-API calls, retries — never on every internal helper. For
pure libraries the honest default is **no metrics at all**; let the app meter
its call to the library.

## OpenTelemetry — at the app edge only

Libraries never touch this. An **application** composes one telemetry layer at
its top level. On the kit's carriers, the `telemetry` skill shows where it goes:
[a CLI](../../telemetry/references/cli.md), [an MCP server](../../telemetry/references/mcp.md)
and [a GitHub Action](../../telemetry/references/actions.md).

The layer is core's `Otlp.layer` / `layerJson` / `layerProtobuf` /
`layerFromConfig` from `effect/observability`, provided an `HttpClient`. Reach
for the optional `@effect/opentelemetry` SDK bridge only when the app must run
the SDK itself.

- **`layerFromConfig` exports nothing** unless `OTEL_<SIGNAL>_EXPORTER` includes
  `otlp` and an endpoint is set; an unset variable counts as an empty list.
- **Request URLs reach exported spans.** `HttpClient` records `url.full`,
  `url.path` and `url.query`, and only a short list of signed-URL query names is
  redacted by default, so a `?token=` or a secret in the path is exported as
  written.
- **Core's `HttpClient` sends `b3` and `traceparent` on every request**: turn
  `HttpClient.TracerPropagationEnabled` off for a client that talks to a third
  party. `HttpClient.TracerDisabledWhen` drops the client span for the requests
  a predicate matches, and `HttpClient.SpanNameGenerator` names it.
- **Never flush or shut down an exporter from business code.** The layers own
  batching and shutdown. A carrier's crash hook is not business code: an MCP
  server's guard flushes before it exits, as
  [the telemetry skill's MCP page](../../telemetry/references/mcp.md) shows.

Before you wire telemetry into an app, export from an HTTP client or server that
carries secrets in URLs, or continue an inbound trace, load
[otlp-export.md](observability/otlp-export.md): it has the layer examples, the
per-signal environment gate and export intervals, the redaction lists and how to
extend them per `HttpApi`, inbound `HttpTraceContext` and `Tracer.externalSpan`,
the propagation switch, and the SDK-bridge anti-patterns. A misconfigured
`layerFromConfig` exports nothing and reports no error.

## How to verify quickly

```bash
cd packages/<pkg> && node --input-type=module -e "
import * as Metric from 'effect/Metric';
console.log(typeof Metric.withAttributes, typeof Metric.tagged);
"   # → function undefined
```

One runtime probe beats an hour of guessing whether a name exists.

## Additional resources

- [references/result-parity.md](observability/result-parity.md) — the Result-parity scope test, the `*Result` naming rule, the adapter carve-out, the two obligations and the review findings. Load when: a public boundary is synchronous and pure, you are adding or reviewing a `*Result` twin, or deciding whether a sync function gets a span.
- [references/custom-loggers.md](observability/custom-loggers.md) — `Logger`'s one method, the format/route split, the built-in loggers as the same composition, `Logger.map`, and what `TestConsole` captures. Load when: writing or reviewing a custom logger, routing logs to stdout or stderr, or testing log output.
- [references/otlp-export.md](observability/otlp-export.md) — core OTLP layers with examples, the `layerFromConfig` environment gate, export intervals, URL redaction in HTTP spans, inbound and outbound trace context, and the `@effect/opentelemetry` bridge and its anti-patterns. Load when: an app exports traces, metrics or logs, an HTTP client or API carries secrets in a URL, a handler continues an inbound trace, or a client talks to a third-party API.
