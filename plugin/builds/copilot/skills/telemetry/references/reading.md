# Reading the kit's telemetry

This page covers what the kit emits and how its names are built. It also covers turning the detail down, naming your
own spans, and testing what a program emits.

## The span index

The generated span index has one page per package. Each page lists the package's spans with their levels, its
attribute keys and its metrics. The [`@effected/github` page](../../effected-packages/references/spans/github.md) is
`spans/github.md`, and every other package's page sits beside it, named for its package directory. Build a dashboard or an alert from
that page, not from a name seen in one trace. A span name, an attribute key and a metric name are public surface, and
a release that renames one says so.

## Span names

- A kit span is `effected.<segment>.<Module>.<operation>`, as in `effected.workspaces.ChangeDetector.affectedPackages`.
- `<segment>` is the package's directory name with each hyphen written as an underscore: `github_actions`, `cli_kit`.
- `<Module>` and `<operation>` are the code's own identifiers.
- The `effected.` prefix marks the kit boundary. Filter on it to separate the kit's work from your own.

## Attributes

- A kit key is `effected.<segment>.<snake_case>`, as in `effected.github.issue_number`.
- Where an OpenTelemetry semantic convention covers the fact, the kit uses its key unprefixed: `http.request.method`,
  `http.response.status_code`, `server.address`, `file.path` and `error.type`.
- On a failure, `error.type` is the tagged error's tag.
- A path is recorded as the caller gave it, never resolved to an absolute path.
- The kit never records document text, file contents, environment or config values, tokens or headers.

## Levels and the trace's detail

- A public boundary span is at core's default level, `Info`.
- A phase and other detail spans declare `level: "Debug"`. The span index lists each span's level.
- `Tracer.MinimumTraceLevel` defaults to `All`, so every span is sampled.
- Raise it to `Info` to drop the `Debug` spans from the export.
- A span below the level is still created. It and its children are unsampled, and the exporter leaves them out.
- Each carrier page says where the level is set: `env.trace` in a CLI, and a layer that provides `Tracer.MinimumTraceLevel`
  in an MCP server or an action.

## Sampling

Sample at the collector, or with `Otlp.layerFromConfig`'s sampler variables. Never delete spans to thin a trace.

- `OTEL_TRACES_SAMPLER` takes `always_on`, `always_off`, `traceidratio`, `parentbased_always_on`,
  `parentbased_always_off` or `parentbased_traceidratio`. Any other value fails the layer.
- `OTEL_TRACES_SAMPLER_ARG` is the share of traces a `traceidratio` sampler keeps, from 0 to 1. It defaults to 1.
- Unset, no sampler runs, and every sampled span is exported.

## HTTP client spans

The packages that send HTTP through your `HttpClient` (`@effected/github`, `@effected/github-actions`, `@effected/npm`,
`@effected/s3`, `@effected/runtimes` and `@effected/jwt`) also produce core's own HTTP client span, under the kit's
span. For `@effected/github-actions` (its cache and artifact backends, tool downloads and the OIDC token request) that
span is all there is: those requests are in no metric family. Core's
`HttpClient.SpanNameGenerator` names it. By default the name is the request method alone, such as `GET`. Turn those
spans off with core's `HttpClient.TracerDisabledWhen`, a predicate over the request:

```ts
import { Layer } from "effect"
import { HttpClient } from "effect/http"

const NoHttpSpans = Layer.succeed(HttpClient.TracerDisabledWhen, () => true)
```

Merge `NoHttpSpans` into the telemetry layer you hand the carrier.

While a tracer is live, core's `HttpClient` also sends `traceparent` and `b3` headers on every request. None of the
kit's clients sends them: each of the packages above turns propagation off for its own requests. Your own requests
still send them. Core's `HttpClient.TracerPropagationEnabled` turns it off. Merge this layer into the telemetry layer
to send none to any host:

```ts
import { Layer } from "effect"
import { HttpClient } from "effect/http"

const NoPropagation = Layer.succeed(HttpClient.TracerPropagationEnabled, false)
```

To turn it off for one third-party client only, transform that client, as the OTLP export page below shows.

Core's client span records the request URL. The effect skill's [OTLP export page](../../effect/references/observability/otlp-export.md)
says which query names it redacts and how to add yours.

## Metrics

| Family | Instruments | Packages | Tags |
| :-- | :-- | :-- | :-- |
| Outbound HTTP | `effected.<segment>.http.requests`, `.http.duration`, `.http.retries` | `github`, `npm`, `s3`, `runtimes`, `jwt` | `http.request.method`, `status_class` |
| Caches | `effected.<segment>.cache.lookups` | `store`, `images` | `hit` |
| Subprocesses | `effected.<segment>.spawn.count`, `.spawn.duration` | `commands`, `git`, `github_actions` | `exit_class` |
| Traversal | `effected.walker.walk.entries` | `walker` | none |
| Builds | `effected.engine.build.duration`, `.build.issues` | `engine` | `outcome`, `severity` |
| Verification | `effected.<segment>.verify.outcomes` | `webhooks`, `jwt` | `outcome` |

Not every package carries every instrument of its family: the span index lists each package's own. Read the tags this
way:

- `http.request.method` is the uppercase method, or `_OTHER` for a method outside the standard set.
- `status_class` is `2xx`, `3xx`, `4xx`, `5xx`, `error` (no complete response, or a status outside 200 to 599) or
  `cancelled` (the attempt was interrupted).
- `exit_class` is `zero`, `nonzero`, `signal` or `cancelled`.
- `hit` is `true` or `false`, and `true` only for a live entry. An absent key and an expired one are both `false`.
- `outcome` on `effected.jwt.verify.outcomes` is `valid`, `malformed`, `unsupported_algorithm`, `bad_signature`,
  `unknown_key`, `key_unavailable`, `expired`, `not_yet_valid`, `invalid_claims` or `other`.
- `outcome` on `effected.webhooks.verify.outcomes` is `valid`, `missing_signature`, `malformed`, `bad_signature`,
  `stale_timestamp` or `other`. The `effected.webhooks.outcome` span attribute takes the same values, `other` aside.
- `outcome` on `effected.engine.build.duration` is `ok`, `failed` or `cancelled`.
- `severity` on `effected.engine.build.issues` is `error`, `warning` or `suppressed`.
- Every tag value comes from a small closed set. No tag carries a URL, a path, a command or an identifier.
- The unit rides a `unit` attribute, such as `s` or `{request}`, where core's OTLP exporter reads it. No unit is in a
  metric's name.

`http.duration` does not time the same span of work everywhere. In `npm`, `s3`, `runtimes` and `jwt` it runs until the
response headers arrive, so a cancel while the body is read is already counted by its status class. In `github` it
includes reading the body, and a cancel mid-body counts as `cancelled`. A failure that carries a response counts by
that response's status in the four; in `github`, only a status error does, and any other failure counts as `error`.

The metrics reach your collector only when your telemetry layer exports metrics: `OTEL_METRICS_EXPORTER=otlp` with
`Otlp.layerFromConfig`.

## Your own spans

- Open one root span around the program, named for what it does: `MyTool.run`, `MyAction.run`. The carriers open none
  for you.
- Name every span `Module.operation`, without the `effected.` prefix. Define a traced operation with
  `Effect.fn("Module.operation")`.
- Give detail spans `level: "Debug"`, so the trace level quietens yours with the kit's.
- Follow the kit's attribute rules: low-cardinality facts, semantic-convention keys where one fits, and no content,
  tokens or resolved paths.

## Testing what a program emits

Capture spans with a tracer of your own, and isolate metrics with a fresh `Metric.MetricRegistry`. The default registry
is shared by every context that provides none, so a test that reads it sees other tests' updates.

```ts
import { assert, it } from "@effect/vitest"
import { Effect, Metric, Tracer } from "effect"

const captureSpans = () => {
  const ended: Array<{ readonly name: string; readonly sampled: boolean }> = []
  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options)
      const end = span.end.bind(span)
      span.end = (endTime, exit) => {
        end(endTime, exit)
        ended.push({ name: span.name, sampled: span.sampled })
      }
      return span
    },
  })
  return { tracer, ended }
}

const jobs = Metric.counter("myapp.jobs", { attributes: { unit: "{job}" }, incremental: true })

const runJob = Effect.fn("Jobs.run")(function* () {
  yield* Metric.update(Metric.withAttributes(jobs, { outcome: "ok" }), 1)
  yield* Effect.void.pipe(Effect.withSpan("Jobs.step", { level: "Debug" }))
})

it.effect("records the job's spans and its counter", () =>
  Effect.gen(function* () {
    const { tracer, ended } = captureSpans()
    const snapshots = yield* Effect.andThen(runJob(), Metric.snapshot).pipe(
      Effect.withTracer(tracer),
      Effect.provideService(Tracer.MinimumTraceLevel, "Info"),
      Effect.provideService(Metric.MetricRegistry, new Map()),
    )
    assert.deepStrictEqual(
      snapshots.map((s) => [s.id, s.attributes]),
      [["myapp.jobs", { unit: "{job}", outcome: "ok" }]],
    )
    assert.deepStrictEqual(ended, [
      { name: "Jobs.step", sampled: false },
      { name: "Jobs.run", sampled: true },
    ])
  }),
)
```

The `Debug` span ends unsampled under `Info`, which is what an exporter would leave out.
