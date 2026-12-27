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
  `http.response.status_code`, `server.address` and `error.type`.
- On a failure, `error.type` is the tagged error's tag.
- The kit records no filesystem location: no working directory, file or directory path. A path inside a repository,
  such as a git pathspec or a GitHub content path, can appear.
- No kit attribute holds document text, file contents, environment or config values, tokens or headers. A span's
  exit is another matter: see [what a span's exit holds](#what-a-spans-exit-holds).

## What a span's exit holds

A span ends with its effect's exit. The exit of a success holds the value the effect produced, and the exit of a
failure holds the live error, which for core's HTTP client span holds the request and its `authorization` header.
Core's OTLP exporter writes a status for a success and no value.

A tracer in the layer a kit carrier is handed receives neither. The carriers are `CliRuntime.main`,
`ProcessTelemetry.make` (and so `McpTelemetry.make` and a Language Server) and `Action.run`:

- A success ends with no value.
- A failure ends with a plain record per error: its name, message, stack and the tag of its `reason`, never the error
  itself.
- An exit that is only an interruption is unchanged.
- `TelemetryRedaction.layer` and `TelemetryRedaction.tracer` drop the success value too, rewrite the message and
  stack, and keep the `reason` tag, which core's exporters send as `effect.error.reason`. A carrier leaves a tracer
  they wrapped alone, so your redactor reads the live error, once.
- An error message that quotes a secret is still exported, unless a redactor rewrites it.

A tracer of your own, or a bridge to another backend, that is installed without a carrier, or in a layer other than
the one the carrier is handed (`CliRuntime.main`'s `platform`, a layer the program provides), reads the whole exit
when it serializes or inspects `span.status.exit`. Wrap its layer in `TelemetryRedaction.withoutValues` from
`@effected/kit`. Without that, these kit spans end with content that can be sensitive:

| Span | What a success holds |
| :-- | :-- |
| `effected.files.AtomicFile.readText`, `.readFileStringOption` | The file's text |
| `effected.files.AtomicFile.readBytes`, `.readPrefix` | The file's bytes |
| `effected.github.GitHubClient.request`, `.requestDecoded`, `.paginate`, `.graphql` | The API's response data |
| `effected.github.GitHubContent.getFile` | The repository file's text |
| `effected.github.WorkflowArtifact.download` | The artifact archive's bytes |
| `effected.crypto.SigV4.sign` | The signed request headers, `authorization` among them |
| `effected.crypto.Hmac.sign` | The MAC |
| `effected.webhooks.SharedSecret.attest` | The attested value, which verifies for that one body |
| `effected.s3.S3Client.get` | The object's body |
| `effected.env.ShellExports.parse` | The environment values |
| `effected.config_file.ConfigFile.loadFrom`, `.load`, `.loadOrDefault`, `.read`, `.readAll` | The decoded configuration |
| `effected.jsonc.Jsonc.parse`, `effected.yaml.Yaml.parse`, `effected.toml.Toml.parse`, `effected.markdown.Markdown.parse` | The parsed document |

`effected.files.AtomicFile.withLock`, `effected.kit.Exclusive.run`, `effected.lsp.LspTrace.request` and
`effected.mcp_kit.ToolReplay.wrap` wrap an effect of yours and end with whatever it produces.

The table is not every span that returns data. For a tracer no carrier covers, treat the exit of any span as
content:

- In your own tracer, record `exit._tag` and each error's name, never the value and never the cause itself. The cause
  holds the live error, which can hold a request and its credentials.
- Before you hand spans to a tracer that records results, run the sensitive call under
  `Effect.withTracerEnabled(false)`, inside a span of your own that ends with nothing sensitive.
- A value held as `Redacted` renders as `<redacted>`. A plain string does not.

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
span. Core's `HttpClient.SpanNameGenerator` names it. By default the name is the request method alone, such as `GET`. Turn those
spans off with core's `HttpClient.TracerDisabledWhen`, a predicate over the request:

```ts
import { Layer } from "effect"
import { HttpClient } from "effect/http"

const NoHttpSpans = Layer.succeed(HttpClient.TracerDisabledWhen, () => true)
```

Merge `NoHttpSpans` into the telemetry layer you hand the carrier.

A request whose exchange is itself a credential has no client span: `GitHubApp.token` and `.revoke`, every
`GitHubUserAuth` call and `OidcTokenIssuer.token`. Neither do the requests of `WorkflowArtifact.download`, whose
address is signed. The operation's own span times those.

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
| Outbound HTTP | `effected.<segment>.http.requests`, `.http.duration`, `.http.retries` | `github`, `github_actions`, `npm`, `s3`, `runtimes`, `jwt` | `http.request.method`, `status_class` |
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
- `exit_class` is `zero`, `nonzero`, `signal`, `cancelled` or `spawn_failed`. `spawn_failed` is a spawn that produced
  no process, such as a missing executable. It adds to `spawn.count` and never to `spawn.duration`, so the histogram's
  count is the processes that ended. A failure ratio over `spawn.count` must name the classes it sums.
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

`http.duration` does not time the same span of work everywhere, and each instrument's description in the span index
says which it measures. In `github_actions`, `npm`, `s3`, `runtimes` and `jwt` it runs until the response headers
arrive, so a cancel while the body is read is already counted by its status class. In `github` it includes reading the
body, and a cancel mid-body counts as `cancelled`. A failure that carries a response counts by that response's status
in the five; in `github`, only a status error does, and any other failure counts as `error`.

In `github_actions` the family covers the cache and artifact backends with their blob transfers, both blob stores, tool
downloads and the OIDC token request. `http.retries` there counts the retries of the cache and artifact RPCs, the blob
transfers and the tool download. `DetachedProcess.httpProbe` is not counted.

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

Capture spans with `SpanCapture` and read metrics with `MetricSnapshot`, both from `@effected/plugin/testing`. Never
hand-write a capturing tracer. The entry imports `effect` from your project, so the package whose tests import it
declares `effect` ([the install rule](../../effected-packages/references/plugin.md#test-helpers-effectedplugintesting)).

```ts
import { assert, it } from "@effect/vitest"
import { MetricSnapshot, SpanCapture } from "@effected/plugin/testing"
import { Effect, Metric, Option, Tracer } from "effect"

const jobs = Metric.counter("myapp.jobs", { attributes: { unit: "{job}" }, incremental: true })

const runJob = Effect.fn("Jobs.run")(function* () {
  yield* Metric.update(Metric.withAttributes(jobs, { outcome: "ok" }), 1)
  yield* Effect.annotateCurrentSpan("jobs.count", 1)
  yield* Effect.void.pipe(Effect.withSpan("Jobs.step", { level: "Debug" }))
})

it.effect("records the job's spans and its counter", () =>
  MetricSnapshot.isolated(
    Effect.gen(function* () {
      const { spans } = yield* SpanCapture.run(runJob()).pipe(
        Effect.provideService(Tracer.MinimumTraceLevel, "Info"),
      )
      assert.deepStrictEqual(yield* MetricSnapshot.series("myapp.jobs"), [
        { attributes: { unit: "{job}", outcome: "ok" }, state: { count: 1, incremental: true } },
      ])
      assert.deepStrictEqual(
        spans.map((span) => [span.name, span.parent, span.sampled, span.outcome]),
        [
          ["Jobs.run", Option.none(), true, "success"],
          ["Jobs.step", Option.some("Jobs.run"), false, "success"],
        ],
      )
      assert.strictEqual(spans[0]?.attributes.get("jobs.count"), 1)
    }),
  ),
)
```

- `MetricSnapshot.isolated(effect)` runs the effect against a fresh, empty metric registry. The default registry is
  shared by every context that provides none, so a test that reads it sees other tests' updates. Read inside it:
  `MetricSnapshot.series(id)` is every series of one instrument, each `{ attributes, state }`, and
  `MetricSnapshot.histogram(id)` is the state of a histogram's first series.
- `SpanCapture.run(effect)` never fails. It answers `{ exit, spans }`: the effect's own exit, and one `CapturedSpan`
  for every span the effect started, in start order, so a parent comes before its children.
- A `CapturedSpan` has `name`, `spanId`, `parent` (the parent span's name as an `Option`, none for a root or an
  external parent), `parentSpanId` (the parent's id as an `Option`, none for a root), `kind` (`"internal"` unless the
  span was started with another, such as `"server"`), `sampled`, `attributes` (a `ReadonlyMap`) and `outcome`.
- `SpanCapture.ancestors(spans, span)` is the span's ancestors among `spans`, nearest first and root last, matched by
  id, and `SpanCapture.ancestorNames` their names. "X is under Y" is
  `assert.include(SpanCapture.ancestorNames(spans, x), "Y")`, and "X's root is Y" is
  `assert.strictEqual(SpanCapture.ancestorNames(spans, x).at(-1), "Y")`. The walk stops at a parent the capture does
  not hold, and `{ until: "Y" }` stops it at the first ancestor named `Y`.
- `outcome` is `"success"`, `"failure"` (a typed failure), `"defect"`, `"interrupt"`, or `"unended"` for a span nothing
  ended. Assert the exact one: a span that fails and a span that is interrupted are different facts.
- The `Debug` span is captured with `sampled: false` under `Info`, which is what an exporter would leave out.
- Each `run` captures on its own, so two runs in one test never see each other's spans.

To read spans while the program is still running, or to capture across several effects, provide `SpanCapture.layer`
and read through the service. `spans` is every span so far, and `find(name)` is the first span of that name as an
`Option`. Each read is a fresh snapshot.

```ts
it.effect("sees a span that is still open", () =>
  Effect.gen(function* () {
    const capture = yield* SpanCapture
    yield* Effect.gen(function* () {
      const open = yield* capture.find("Jobs.run")
      assert.deepStrictEqual(Option.map(open, (span) => span.outcome), Option.some("unended"))
    }).pipe(Effect.withSpan("Jobs.run"))
    const ended = yield* capture.find("Jobs.run")
    assert.deepStrictEqual(Option.map(ended, (span) => span.outcome), Option.some("success"))
  }).pipe(Effect.provide(SpanCapture.layer)),
)
```

Provide the layer per test. A layer shared by a suite accumulates every test's spans. Both forms replace the tracer
for the program under test, so nothing is exported while a capture is installed.
