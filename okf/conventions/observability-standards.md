---
type: Convention
title: Observability standards
description: Kit libraries emit spans, metrics and debug logs through Effect core's primitives under the effected.<segment> prefix and never export; the application owns the tracer, exporter, sampling and trace level, and a scanner and two root tests enforce the rules.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - observability
sources:
  - id: effect-effect
    resource: ../../.repos/effect/packages/effect/src/Effect.ts
  - id: effect-tracer
    resource: ../../.repos/effect/packages/effect/src/Tracer.ts
  - id: effect-metric
    resource: ../../.repos/effect/packages/effect/src/Metric.ts
  - id: effect-http-client
    resource: ../../.repos/effect/packages/effect/src/http/HttpClient.ts
  - id: span-index
    resource: ../../lib/scripts/span-index.ts
  - id: span-index-test
    resource: ../../__test__/span-index.test.ts
  - id: telemetry-imports
    resource: ../../__test__/telemetry-imports.test.ts
  - id: library-log-levels
    resource: ../../__test__/library-log-levels.test.ts
  - id: github-metrics
    resource: ../../packages/github/src/internal/metrics.ts
  - id: span-capture
    resource: ../../packages/testing/src/SpanCapture.ts
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-04T00:00:00Z"
  - id: owner-ruling-output
    resource: https://github.com/spencerbeggs/effected/issues/1678
    author: human:spencer
    last_modified: "2026-12-10T00:00:00Z"
  - id: owner-ruling-package
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-26T00:00:00Z"
  - id: owner-ruling-seal
    resource: https://github.com/spencerbeggs/effected/issues/1818
    author: human:spencer
    last_modified: "2026-12-26T00:00:00Z"
  - id: span-seal
    resource: ../../packages/telemetry/src/SpanSeal.ts
  - id: span-veil
    resource: ../../packages/telemetry/src/SpanVeil.ts
  - id: owner-ruling-http
    resource: https://github.com/spencerbeggs/effected/issues/1572
    author: human:spencer
    last_modified: "2026-12-14T00:00:00Z"
  - id: http-metrics
    resource: ../../packages/http/src/HttpMetrics.ts
  - id: span-results
    resource: ../../__test__/span-results-copies.test.ts
  - id: owner-ruling-span-values
    resource: https://github.com/spencerbeggs/effected/issues/1818
    author: human:spencer
    last_modified: "2026-12-24T00:00:00Z"
  - id: spawn-metrics
    resource: ../../packages/telemetry/src/SpawnMetrics.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T23:03:58Z
x-okfit-integrity:
  generated:
    body: 1f2feb8166eead9d
---

# Observability standards

A kit library instruments; an application decides whether any of it is
collected. Libraries call Effect core's primitives directly: there is no
wrapper around `Effect.fn` or `Effect.withSpan`, and every span site writes
its own literal name.[^owner-ruling]

What the sites share is in [`@effected/telemetry`](../modules/telemetry.md),
which ships pipeables and pure helpers only and never opens or names a span:
`SpanSeal.seal`, `SpanVeil.veil` and `SpanVeil.unveil`, the subprocess family's recording rule,
`CauseMessage.fromUnknown` and `ErrorType.fromCause`. Take it as a regular dependency, and never
copy one of its helpers into a package.[^owner-ruling-package]

The outbound HTTP helpers live in an HTTP package instead: [`@effected/http`](../modules/http.md) holds the outbound
HTTP family's recording rule (`HttpMetrics`) and the client that sends no
trace context (`HttpTracing.withoutPropagation`), because every package that
calls a third party over core's `HttpClient` needs the same two and their
copies drifted. It has `effect` as its only peer and no
`node:` import, so `jwt` and `s3` still run on workerd through it. The
instruments themselves stay each package's own. See
[outbound HTTP helpers live in `@effected/http`](../decisions/outbound-http-helpers-in-http.md).[^owner-ruling-http]

## Responsibility

| Concern | Library | Application |
| :-- | :-- | :-- |
| Spans | Public fallible boundaries, IO boundaries, phases of IO-bearing operations | Root span, business operations |
| Attributes | Low-cardinality facts about the operation | Resource attributes: service name, version, environment |
| Metrics | The families below | Business and SLO metrics |
| Logs | Debug and trace, plus actionable warnings | Level, format, destination |
| Export | Never | Tracer layer, exporter, sampling, trace level |

The exporter enters at the carrier that starts the process. Binding a
library to one telemetry backend would bind every consumer to it, whatever
the application wants. `kit` and `app` start no process and take no
exporter. The carriers take the application's layer:

- `cli-kit`: `CliRuntime.main`'s `telemetry` option (a layer, or an
  effect answering one or `undefined` for none, run only where the layer
  builds, so a dynamic `import()` in it loads the exporter only for a run
  that asked), built over the
  platform and released after the failure report; `CliEnv`'s
  `trace: { level?, envVar? }` sets `Tracer.MinimumTraceLevel` for the
  program. `main` runs the program under one carrier span,
  `effected.cli_kit.CliRuntime.main`, which a failure ends with
  `error.type` (the failure's `_tag`, else its class name, else `_OTHER`,
  a plain object included, never its message); it is the only root span the kit opens, and it carries no
  stack frame, so the failure report's span trail never names it.
- `mcp-kit`: `McpTelemetry.make({ layer, flush })` returns `{ layer,
  beforeExit }`, one build shared by the server's layer and
  `McpGuardedServer.beforeExit`, which the crash guard runs (bounded by 2
  seconds) before it exits. It delegates to `kit`'s `ProcessTelemetry.make`,
  which a Language Server uses directly. Both build on a runtime of their
  own, so their `loggers` option installs the server's loggers beneath the layer, or a
  merging logger merges with Effect's defaults instead. See the
  [stdout gotcha](../gotchas/mcp-telemetry-stdout.md) for why the helper
  exists.
- `github-actions`: `Action.run`'s `layer` option. `Action.run` holds that
  layer's scope itself and closes it after the failure report, with the
  run's real exit; a release that fails prints one `::warning::` and leaves
  the exit code unchanged.

When the application's layer fails to release, no carrier changes the exit
code: `cli-kit` and `mcp-kit` log the failure at `Debug` on stderr, and the
action prints one `::warning::`.

## Dependency rule

- Allowed in a library's `src/`: `Effect.fn`, `Effect.withSpan`,
  `Effect.annotateCurrentSpan`, `Effect.annotateLogs`, `Effect.logDebug`,
  `Effect.logTrace`, `Metric.*`, and the types of
  `Tracer`.[^effect-effect][^effect-metric]
- Forbidden in every package's `src/`: any import of `effect/observability`,
  `@effect/opentelemetry` or `@opentelemetry/*`. The carriers obey it too:
  they take the application's layer rather than import an exporter.
- Installing a tracer or its level, or overriding sampling, is allowed
  only in the carriers (`cli-kit`, `mcp-kit`, `github-actions`), the
  private test kit, and two files of `kit`: `TraceLevel.ts`, whose
  `TraceLevel.layerFromEnv` sets the level only in a layer the
  application provides to its own entry point, and `TelemetryRedaction.ts`,
  whose `TelemetryRedaction.layer` wraps the tracer of a telemetry layer
  the application hands it, so the application still
  decides.[^telemetry-imports] The rule reads tokens and flags:
  - `.setTracer`, and `withTracer` called or reached as a member;
  - a value use of `Tracer.Tracer` or `Tracer.MinimumTraceLevel`, of
    core's aliases `References.Tracer` and `References.MinimumTraceLevel`,
    and of either namespace under a name it was imported as;
  - a named import of `MinimumTraceLevel` or `Tracer` from `effect/Tracer`
    or `effect/References`, of `setTracer` from `effect/Layer` or of
    `withTracer` from `effect/Effect`, unless it is a `type` import;
  - a `sampled:` span option.

  A type position passes: an annotation, a union or intersection member,
  and any type argument, as in `Effect.Effect<void, never, Tracer.Tracer>`.
  The rule does not see a reference written after a `:` as a value (an
  object literal's property, a ternary's else branch), a re-export or a
  dynamic `import()`.
- Both rules are a source scan over `packages/*/src`, not a `package.json`
  check: `effect/observability` is a subpath of `effect`, so no manifest
  shows it. The scan reads comments too, so a TSDoc `@example` that imports
  an exporter fails it: declare the exporter layer in the example
  (`declare const Telemetry: Layer.Layer<never>`) instead of importing it.
- Tests assert on spans through `SpanCapture.run` from `@effected/testing`,
  which runs an effect under a capturing tracer and returns its exit with
  every span it started.[^span-capture]

## Span names

- Shape: `effected.<segment>.<Module>.<operation>`, four dot-separated
  parts, for example `effected.workspaces.WorkspaceDiscovery.listPackages`.
- `<segment>` is the package directory name with every hyphen replaced by
  an underscore: `effected.cli_kit.`, `effected.github_actions.`. The same
  segment prefixes attribute keys and metric names, so one spelling is
  valid in all three.[^span-index]
- `<Module>` and `<operation>` are the code identifiers, verbatim, at the time
  the span is added. Moving or renaming the code later does not rename the span.
  Renaming one is a deliberate break with its own ledger entry. For an
  internal function the module is the owning module or file
  (`effected.workspaces.sourceWalk.walkSources`).
- Stutter is accepted where the module shares the package's name:
  `effected.yaml.Yaml.parse`.
- A phase or detail span is a span of its own, named for the function that
  does that phase, not a fifth segment appended to its parent's name:
  `effected.engine.Runner.syncFile` and `effected.engine.Runner.syncCatalog`
  run under `effected.engine.Runner.run`.
- Names are quoted string literals, unique across the kit. Variable parts
  go in attributes. A template literal is rejected even without a
  substitution: the scanner would read its raw text where the runtime uses
  the cooked value, and one spelling keeps every name greppable.
- The `effected` tool's own spans carry their package segment like every
  other: a `cli` span is `effected.cli.SchemaValidate.runValidate`.
- Use meaningful operation names (`listPackages`, `getPackage`), never
  `helper`, `run` or `process` on their own.
- The prefix marks the kit boundary. Application code built on the kit
  names its spans `Module.operation`, without it.

## Span levels

- A public boundary span takes the default level, `Info`, which is core's
  `CurrentTraceLevel` default.[^effect-tracer] A public member stays at
  `Info` even when it is always called nested, so a direct caller's span is
  never hidden.[^owner-ruling]
- A phase or other detail span declares `level: "Debug"`. Both
  `Effect.fn(name, options)` and `Effect.withSpan(name, options)` accept it
  through their span options.[^effect-effect][^effect-tracer] Seven do
  today, among them `effected.jwt.JwksResolver.fetch` and
  `effected.github.ChangelogInfo.batch`; the span index lists every level.
- Verbosity is core's `Tracer.MinimumTraceLevel`. It defaults to `All`, so
  every span is on by default; an application raises the threshold to
  quieten the kit. A span below the threshold is still created, and its
  sampling decision is forced to false.[^effect-tracer] The kit owns no
  verbosity setting of its own.

## Granularity

Gets a span:

- Every public fallible Effect boundary. Coverage is uniform: if one method
  of a service is traced, all are.
- Every IO boundary: file read or write, network call, subprocess, cache
  fall-through.
- Each phase of an IO-bearing operation that can hold a meaningful share of
  its time, at `Debug`.
- Loading plugins: one span around the whole set
  (`effected.bundler.plugins.loadPlugins`), at the default level because
  `loadPlugins` is public, with no span per plugin.

Never gets a span:

- A sync `Result` twin, or anything inside a sync engine (see the
  [sync-primitive policy](sync-primitive-policy.md)).
- Per-item work in a loop.
- A pure helper.

One top-level kit call produces no more than about 20 spans, however large
its input. A hot path called thousands of times gets one span around the
batch and a histogram for the per-call figure.

Every kit package that sends through Effect's `HttpClient` (`github`,
`github-actions`, `jwt`, `npm`, `runtimes`, `s3`) also emits core's own
HTTP client span for each attempt, named by `HttpClient.SpanNameGenerator`
(the method, then the URL template when one is known). Those spans are
core's, not the kit's: they sit outside the 20-span budget and the
`effected.` naming, and the application turns them off with core's
`HttpClient.TracerDisabledWhen`.[^effect-http-client][^owner-ruling]

`sbom` sends through `HttpClient` too and emits no client span: both of its
requests, to Fulcio and to Rekor, run with tracing off, since their bodies
hold the identity token and the signed payload.

None of those packages, `sbom` included, sends trace context. Each wraps its client in
`@effected/http`'s `HttpTracing.withoutPropagation`, which turns core's
`HttpClient.TracerPropagationEnabled` off on every request it sends, so no
`traceparent` or `b3` header carries the process's trace and span ids to a
third-party host. Core ships no client combinator for the reference, so the
transform is written once there, never inlined. For the others, the
client span is still recorded locally.[^effect-http-client]

Define a traced operation with `Effect.fn("effected.<segment>.<Module>.<operation>")(function* () { ... })`
rather than a function returning an anonymous `Effect.gen`, which loses
the tracing structure. Where a boundary wants stack frames and no span
(a pure helper or per-item step), call bare `Effect.fn(body)`, which
captures a stack-frame boundary without creating a span.[^effect-effect]
Use `Effect.fnUntraced` only with a measured overhead justification: it is
rare and low-level, not a default performance optimization.

## Sealed and veiled spans

**Every span in the kit is sealed or veiled inside.**[^owner-ruling-seal] A
span ends with the exit of the effect it wraps, so a tracer that records or
serializes exits is handed whatever the effect succeeded with. The rule has no
exception for a harmless value: a uniform rule can be checked, and a value that
is harmless today need not stay so.

| | `SpanSeal.seal` | `SpanVeil.veil(standIn)` |
| :-- | :-- | :-- |
| Success | ends as an empty success | ends with an empty token |
| Failure, defect | reaches the span as it is | ends with what `standIn` returns for it |
| Needs outside the span | nothing | `SpanVeil.unveil` or `SpanVeil.unveiled` |
| Choose when | no error can hold a secret or a child's output | one can, or the span encloses a subprocess or a response body |

Seal by default. Veil where the [data safety](#data-safety) rules ask for it,
and where an error's fields can hold a credential, a body or a child's
output.[^span-seal][^span-veil] Either goes in one of two forms:

- the pipeables of a traced function:
  `Effect.fn("effected.<segment>.<Module>.<operation>")(body, SpanSeal.seal)`;
- the step before a span: `self.pipe(SpanSeal.seal, Effect.withSpan("name"))`.

Put it last inside the span: the scanner requires that of both. A step after
a veil can end the span with a value or an error the veil never saw. A step
after a seal may be a helper that opens a span of its own, and the seal would
then land on that span. A generic function whose type parameters `SpanVeil.unveiled` would lose may
veil in its body instead: the body's only `return` is its last statement,
`return yield* veiled(...)`, and every earlier `yield*` reads a service.

`pnpm spans:check` fails on a site with neither, naming its file, line and
span. It accepts the functions by where they are imported from, never by name
alone: `SpanSeal.seal` and `SpanVeil.veil` of a namespace imported from a
module subpath (`import * as SpanSeal from "@effected/telemetry/SpanSeal"`) or
by name from the package root, and `OutputVeil.veil` of `@effected/commands`,
imported either way.
A `seal` or `veil` imported by itself, and a member reached through a namespace
of the whole package (`Telemetry.SpanSeal.seal`), are reported as bare. It
follows a veil bound to a `const` in the file or exported by another file of
the package.[^span-index] A data-first `Effect.withSpan(self, "name")` fails:
write it piped.

Some spans are applied where the scanner cannot follow: an `Effect.fn("name")`
passed as a value, a `withSpan` that is no step of a `pipe`, `Effect.useSpan`
and `Effect.makeSpan`. Seal the effect where it is applied, and say where in a
`// span-seal-allow: <reason>` line comment directly above the site. The reason
is mandatory, and the span index prints it. The comment is for a shape, never
for a value: above a site the scanner can read, or above none, it is itself a
failure. Three sites carry one: `runtimes`' `BunResolver` and `DenoResolver`,
whose `Effect.fn` is applied in `src/internal/githubRuntime.ts`, and
`cli-kit`'s `CliRuntime.main`, whose `useSpan` body pipes `SpanSeal.seal` directly
before `Effect.provideService(Tracer.ParentSpan, span)`.

## Attributes

- Kit keys are `effected.<segment>.<key>` in snake_case, for example
  `effected.github.issue_number`. The same keys annotate logs.
- Each package declares its keys once, in an `Attr` registry in its own
  `src/internal/telemetry.ts`. Call sites reference `Attr.<member>`, so a
  typo is a compile error. No registry is shared across packages, and a
  package with no attribute site needs none.[^span-index]
- Where an OpenTelemetry semantic convention covers the fact, use its name
  unprefixed. The scanner accepts only the keys on its allowlist
  (`SEMCONV`): `http.request.method`, `http.response.status_code`,
  `server.address`, `url.template`, `file.size`, `error.type` and
  `process.exit.code`. A package whose only keys are these needs no `Attr`
  registry. No key whose value is a filesystem location
  (`file.path`, `file.directory`, `process.executable.path`) is on it, so
  `pnpm spans:check` rejects one.
- A pre-existing wire field that cannot move takes a documented exemption:
  a `// span-index-allow: <reason>` line comment directly above the site.
  The reason is mandatory and the span index lists every exempt site. It is
  for caller-supplied or package-internal control keys only: today
  `cli-kit`'s NDJSON `component` field, `kit`'s `stream`, `store`'s
  migration keys shared with effect/sql's `Migrator`, and
  `github-actions`' `ActionLogger.annotated`.
- No `effected.package.version` attribute: the span name already carries
  the package.
- On failure, `error.type` is the tagged error's tag.
- A span's exit is data a tracer may inspect or serialize, not only an
  annotation: a span over a child process's output ends with a stand-in that
  holds none of it, as [`commands`](../modules/commands.md#errors) does. The
  full rule is under [Data safety](#data-safety).

## Metrics

| Family | Instruments | Packages |
| :-- | :-- | :-- |
| Outbound HTTP | `http.requests` counter, `http.duration` histogram, `http.retries` counter where the client retries | `github`, `github-actions`, `npm`, `s3`, `runtimes`, `jwt`, `sbom`; retries in `github`, `github-actions`, `runtimes` and `sbom` |
| Caches | `cache.lookups` counter, tagged `hit` | `store`, `images` |
| Subprocesses | `spawn.count` counter, `spawn.duration` histogram | `commands`, `git`, `github-actions` |
| Filesystem traversal | `walk.entries` histogram per top-level walk | `walker` |
| Builds | `build.duration` histogram, `build.issues` counter by severity | `engine` |
| Verification | `verify.outcomes` counter | `webhooks`, `jwt` |

- The outbound HTTP family is recorded through `@effected/http`'s
  `HttpMetrics` and nowhere else: `HttpMetrics.instrument` (to the response
  headers), `HttpMetrics.instrumentWithBody` (through a buffered body) and
  `HttpMetrics.countRetries` (over `recordRetry`). A package declares its three instruments in its
  own `metrics.ts` and hands them over as one family,
  `const outbound = { requests, duration, retries } satisfies HttpMetrics.Instruments`,
  the type written through a namespace import of
  `@effected/http/HttpMetrics`; the scanner copies the tags `HttpMetrics`
  records onto each instrument so handed, so the package's index lists them
  as its own.[^http-metrics]
- Declare every instrument once, as a module-level constant in the
  package's `src/internal/metrics.ts`, named
  `effected.<segment>.<measure>` in lowercase snake_case segments and
  unique across the kit. The scanner rejects one declared anywhere else and
  indexes each with its kind, unit, description, tag keys and each key's
  closed value set.[^span-index]
- Effect's `Metric` has no unit option. Put the UCUM unit in the
  constructor's static `attributes` as `unit` (`s`, `{request}`), where
  core's OTLP exporter reads it, and never in the name.[^github-metrics]
- Tag keys are plain snake_case (`status_class`, `exit_class`, `hit`,
  `outcome`, `severity`) or a semantic-convention key
  (`http.request.method`), never namespaced: the instrument name already
  carries the package. Each instrument takes a fixed key set and every
  value comes from a closed set, about 100 combinations at most:
  - `http.request.method`: `GET`, `HEAD`, `POST`, `PUT`, `PATCH`,
    `DELETE`, `OPTIONS`, else `_OTHER`;
  - `status_class`: `2xx`, `3xx`, `4xx`, `5xx`, `error` (no complete
    response, or a status outside 200 to 599) and `cancelled` (the attempt
    was interrupted, a timeout included);
  - `exit_class`: `zero`, `nonzero`, `signal`, `cancelled` and
    `spawn_failed` (the spawn produced no process; it is counted and never
    timed, so `spawn.duration`'s count is the processes that ended).
- `http.duration` does not mean the same in every package, and each
  instrument's description says which it measures. In `github-actions`,
  `npm`, `s3`, `runtimes`, `jwt` and `sbom` (`HttpMetrics.instrument`) it runs from
  sending an attempt until its response headers arrive, so a cancel while
  the caller reads the body is already counted by status class. In `github`
  (`HttpMetrics.instrumentWithBody`) the body is read inside the counted
  region, so the duration includes it and a cancel mid-body is
  `cancelled`. The failure rule differs with it: `github` counts a failure
  by its status only for a status error, and the others count any failure
  that carries a response by that response's status. See
  [the github transport decision](../decisions/github-httpclient-transport.md).
- Never tag a URL, route, path, key, owner, token or status code number.
- Histograms declare explicit boundaries. Record through an exit handler,
  or a plain update that cannot fail, so recording cannot fail, delay an
  interrupt or change the operation's types. The two cache sites record
  inline.[^effect-metric]
- Not instrumented, by choice: `shell`, `glob`, `bundler`,
  `runtimes`' cache, `github-actions`' `DetachedProcess.httpProbe` (a
  readiness poll of the action's own child on the ambient client, which
  emits only core's HTTP client span), and cache entry gauges. Format parsers carry no metric
  family.[^owner-ruling] Some subprocess paths are uncounted too: see
  [uncounted subprocess paths](../limitations/uncounted-subprocess-paths.md).
- A metric belongs at a boundary someone can act on, never on every
  internal call.

## Logs

- Library code logs at debug or trace, with structured values rather than
  interpolated strings. A warning is allowed for misuse the caller can fix,
  or for a degradation an operator can act on while the operation carries
  on (a cache that falls back to no cache, a bundled snapshot used in place
  of a fetch).[^owner-ruling]
- Errors go through the typed error channel, not a log.
- Log annotation keys are the span attribute keys, from the same registry.
- The tool packages, the plugin and the carriers are applications for this
  rule and may log at any level: `cli`, `engine`, `mcp`, `plugin`,
  `cli-kit`, `mcp-kit` and `github-actions`. Any other exception is one
  file in the test's `ALLOWED` list with its reason: today `lsp`'s
  `LspStdio.ts` (the language server's own launch-failure report),
  `kit`'s `StdoutDivert.ts` (re-emits diverted output at the
  caller's level) and `kit`'s `ProcessTelemetry.ts` (a failed crash-exit
  flush, reported at error because no caller remains).[^library-log-levels]

## Data safety

- Never record document text, file contents, environment values, config
  values, tokens or headers.
- Never record a filesystem location, in a span attribute or a log
  annotation: a working directory, a file or
  directory the operation reads or writes, a clone or worktree target. A
  caller's path is usually absolute, and a library does not know the project
  root, so it cannot relativize one. A path inside a repository's own tree (a
  git pathspec, a GitHub content path) is not a location and may be
  recorded.
- Strip userinfo, query strings and fragments from URLs. Prefer
  `url.template`.
- Error attributes carry the tag and a fixed message.
- **Through a carrier, no live value reaches the exit a span ends
  with.**[^owner-ruling-span-values] A success ends with `Exit.void`, and a
  failure holds each error's name, message, stack trace and `reason` tag as a
  plain object in place of the error. Each carrier applies this to the tracer
  of the layer it is handed: `cli-kit`'s `CliRuntime.main` and `kit`'s
  `ProcessTelemetry.make` (and through it `mcp-kit`'s `McpTelemetry.make` and
  a Language Server) with `kit`'s `TelemetryRedaction.withoutValues`, and
  `github-actions`' `Action.run` with a copy of the rule in its own
  `internal/spanResults.ts`, because it takes no edge to `kit`. The root
  `span-results-copies` test runs both over one table of exits and fails when
  they differ.[^span-results] The rule has no opt-out and covers every span
  the tracer is given: the kit's, the application's, and core's HTTP client
  span, whose response and whose `HttpClientError` both hold the live request
  and its `authorization` header. Status, timing, attributes, events, links
  and an interrupt-only exit are unchanged, and core's OTLP exporter sends
  what it sent before.
  - A tracer the application wrapped in `TelemetryRedaction.layer` is left
    alone, so its redactor reads the program's own error and runs once.
  - The text of a failure is still exported: a message that quotes a secret
    or a path carries it. `TelemetryRedaction.layer` redacts that.
  - It does not cover a tracer installed without a carrier, one installed in
    another layer of a carrier (`CliRuntime.main`'s `platform`, a layer the
    program itself provides), a tracer's own `context` hook, which sees the
    running fiber, or the live cause a logger is handed. A library therefore
    still keeps a credential out of its own span: the subprocess rule below
    stands, and a credential mint runs its request with tracing off.
- **Every span withholds its success value**, by `SpanSeal.seal` or a veil: see
  [sealed and veiled spans](#sealed-and-veiled-spans). A seal does not hide a
  failure: where an error can hold a secret or a child's output, veil instead.
- **No span exit holds what a child process printed.**[^owner-ruling-output]
  Two halves, both required:
  - An error's `message` never carries subprocess output. The output stays
    on a field the caller reads on purpose (`stdout`, `stderr`, `detail`),
    and a `messageWithOutput()` method renders its tail for a caller that
    wants it in its own log, as `commands`' `CommandFailedError` does.
  - The message rule does not clear a span exit: the error still holds the
    output on its field, and a success value that is output (`Git.show`,
    `Git.revParse`, `LspProbe.initialize`) is the exit itself. So every span
    over a subprocess ends with a stand-in: the value swapped for an empty
    token and each error for one with its output fields dropped, swapped
    back outside the span so the caller receives the real objects.
    `@effected/commands`' `OutputVeil` is that mechanism. A module that may
    not import `commands` (all of `git`, `github-actions`, `lsp`,
    `package-json` and `bundler`, and `npm`'s vocabulary modules) takes `SpanVeil.veil`
    from `@effected/telemetry`, which `OutputVeil` is built on. `http` takes it for another
    reason: `ResponseBody`'s spans enclose a response body and a stream
    error that holds the live request.
  - A veil protects only the span that applies it: an error that carries
    output crosses every span above it, a consumer's included. So a span
    that encloses a veiled one and can see its error (`npm`'s
    `Manifest.resolve` over a subprocess catalog resolver) applies its own.
  - No log line emitted inside a kit span carries subprocess output: core's
    `tracerLogger` writes every log line (message, annotations and a logged
    cause) to the current span as an event, so a `logDebug` of a child's
    stdout puts it in the trace at a Debug minimum level whatever the
    span's exit holds. A transcript line names the argv, the exit code and
    byte counts, never the text. An action that wants a child's complaint
    in its own runner log writes it through a channel that is not a span
    event, never through `Effect.log*`.
  - The rule covers every error that wraps a child's failure, not only the
    ones that spawn: `npm`'s `CatalogAssemblyError` (a pnpmfile hook's
    error) and `bundler`'s `BundlerError` keep the cause's text out of
    `message` and render it through `messageWithOutput()`.
  - Each package whose spans enclose a subprocess has a recording-tracer
    test (`*.leak.test.ts`, the technique of `commands`'
    `__test__/Run.leak.test.ts`) showing no child output in any of its span
    exits, attributes or events, with a case run at a Debug minimum level.
- Core's OTLP tracer exports a failed span's error message as its status
  message and the message and stack trace as an `exception` event, and its
  logger does the same for a logged cause. A library cannot stop that: the
  application wraps its telemetry layer in `kit`'s
  `TelemetryRedaction.layer`, which rewrites each error before the tracer,
  the loggers the layer adds and core's `tracerLogger` (whose span events
  carry the printed cause) read it. A log line's own message is not
  rewritten, so a carrier that logs a report built from a failure reads
  `TelemetryRedaction.current` and hands those loggers the report of the
  redacted cause through `TelemetryRedaction.exportAs`: `cli-kit`'s
  failure report does. A library logs a cause in the cause slot
  (`Effect.logDebug("text", cause)`), never inside a message object.

## Enforcement

- `pnpm spans:generate` runs the scanner in `lib/scripts/span-index.ts`
  and writes one index file per package under
  `plugin/skills/effected-packages/references/spans/<pkg>.md`: span names,
  levels and whether each span's exit is sealed or veiled, attribute keys with their registry members, exempt sites (one
  row per file, key and reason), metric instruments, and each instrument's
  tag keys with their closed value sets. It is the reference for dashboards
  and alerts; never hand-edit it.[^span-index]
- `pnpm spans:check` exits 1 on any naming, level, seal, attribute or metric
  violation, on a `span-seal-allow` comment that exempts nothing, on a file that shadows its package's `Attr` registry (a local
  declaration, or an `Attr` imported from anywhere but the package's
  `telemetry` module), or when a regeneration differs from the committed
  index; it exits 64 on a usage error. Both commands take `--root <dir>`.
  The root `__test__/span-index.test.ts` runs the same check over the
  repository and drives the command itself.[^span-index-test]
- Both commands read every `packages/*/src` file on disk that git tracks or
  does not ignore, so a new source file is checked before it is added; a
  tracked file deleted from the working tree is skipped.
- The scanner reads a span's level only from the options object's own
  `level` property (`useSpan`'s options are its middle argument of three),
  and reports a level that is not a literal. It reads type arguments
  (`Effect.fn<T>(`), the data-first `withSpan`, `withSpanScoped`,
  `annotateLogs` and `annotateSpans` by arity, `Effect` and `Metric` under
  any name a file imports them as, and a `Metric` constructor imported by
  name or destructured. A description is read with its escapes cooked.
- Tag values are read from the file's own code: literals, `satisfies` and
  `as`, ternaries, a `Set.has(x) ? x : fallback` guard over a literal
  `Set`, annotated declarations and parameters, local literal-union types,
  `Option.Option<T>` behind `.value`, the effect type a data-first
  `Effect.flatMap` callback receives, and a local function's return type
  or returned expressions. What none of those reaches is listed in the
  index as not read statically, with its source text, never guessed:
  today `webhooks`' `WebhookVerificationError["reason"]`, a type from
  another module.
- The subprocess family is recorded through `@effected/telemetry`'s
  `SpawnMetrics.observeSpawn`, `SpawnMetrics.observeExit` and `SpawnMetrics.observeExitStatus` (which awaits
  `exitStatus` rather than `exitCode`). A package declares its two
  instruments in its own `metrics.ts` and hands them over as one value. The
  scanner copies a shared tag onto each member of a `satisfies
  SpawnMetrics.Instruments` literal, resolving the namespace to the module it is
  imported from, and refuses a member the recording module neither
  tags nor updates; the duration, updated with no tag, has no tag to
  copy.[^spawn-metrics]
- `__test__/telemetry-imports.test.ts` enforces the dependency rule and
  `__test__/library-log-levels.test.ts` the log levels, both over the same
  `packages/*/src` files the scanner reads.[^telemetry-imports][^library-log-levels] The
  log-level rule catches a call, a reference passed along
  (`const log = Effect.logError`), a bracket access (`Effect["logInfo"]`),
  an aliased `Effect` namespace, and a named import or destructuring of a
  logging member.
- The scanner is a hand-written lexer and has blind spots it does not
  report (attributes on `Layer.withSpan` or `Stream.withSpan`,
  `span.attribute(...)`, a named `Effect` member import such as
  `import { withSpan } from "effect/Effect"`, an `Attr` bound as a
  parameter or a destructured name, and a two-argument `withSpan` or
  `annotateLogs` whose arguments are both expressions, whose name or keys
  it reports as non-literal rather than reads); review covers them.

## Stability

Span names, attribute keys and metric names are public surface. Before
1.0, renaming or removing one is a minor bump with an upgrade-ledger entry
(see the [ledger entry model](../models/renovate-ledger-entry.md)). Adding
one is a minor. A refactor with identical telemetry output is a patch.

[^effect-effect]: `.repos/effect/packages/effect/src/Effect.ts` — `fn`
    (named and bare forms, span options), `fnUntraced`, `withSpan`,
    `annotateCurrentSpan`, `annotateLogs`, `logDebug` and `logTrace`.
[^effect-tracer]: `.repos/effect/packages/effect/src/Tracer.ts` —
    `SpanOptionsNoTrace.level`, `CurrentTraceLevel` (default `Info`) and
    `MinimumTraceLevel` (default `All`, forces sampling false below it).
[^effect-metric]: `.repos/effect/packages/effect/src/Metric.ts` — the
    counter, gauge and histogram constructors.
[^effect-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts`
    — the client span, `SpanNameGenerator`, `TracerDisabledWhen` and
    `TracerPropagationEnabled`.
[^span-index]: `lib/scripts/span-index.ts` — the scanner: the naming rule,
    `telemetrySegment`, the `Attr` registry, shadow and `SEMCONV` checks, the
    `span-index-allow` exemption, the seal rule and its `span-seal-allow`
    exemption, the metrics rules, the metric tag reader,
    the index renderer and `sourceFiles`, the file listing the two telemetry
    tests share.
[^span-index-test]: `__test__/span-index.test.ts`
[^telemetry-imports]: `__test__/telemetry-imports.test.ts`
[^library-log-levels]: `__test__/library-log-levels.test.ts` —
    `APPLICATION_PACKAGES` and `ALLOWED`.
[^github-metrics]: `packages/github/src/internal/metrics.ts` — the HTTP
    instruments, the `unit` attribute and the closed tag values.
[^span-capture]: `packages/testing/src/SpanCapture.ts`
[^owner-ruling]: conversation with the repository owner, 2026-12-04 —
    the approved kit telemetry design, its follow-up ruling dropping the
    parser metrics family, and the branch's rulings on hyphenated segments,
    nested public spans at `Info`, operator-actionable warnings and core's
    HTTP client span.
[^owner-ruling-http]: Owner's ruling on
    [#1572](https://github.com/spencerbeggs/effected/issues/1572),
    2026-12-14: the copied outbound HTTP helpers move into `@effected/http`,
    an HTTP package and not the shared telemetry package the 2026-12-04
    ruling forbade (a ruling since reversed); `github-actions`' own HTTP clients join the outbound
    family; the subprocess module stayed copied until 2026-12-26;
    `http.duration` keeps its two meanings.
[^span-results]: `__test__/span-results-copies.test.ts`, over
    `packages/kit/src/TelemetryRedaction.ts` and
    `packages/github-actions/src/internal/spanResults.ts`.
[^owner-ruling-span-values]: Owner's ruling on
    [#1818](https://github.com/spencerbeggs/effected/issues/1818),
    2026-12-24: the carriers strip failed spans by default as well as
    successful ones, and `github-actions` keeps its copy, held by a drift
    test.
[^http-metrics]: `packages/http/src/HttpMetrics.ts` — `HttpMetrics.Instruments`,
    `HttpMetrics.instrument`, `instrumentWithBody`, `observeAttempt`,
    `recordRetry`, `methodTag` and `statusClass`.
[^spawn-metrics]: `packages/telemetry/src/SpawnMetrics.ts` —
    `SpawnMetrics.Instruments`, `SpawnMetrics.observeSpawn`, `SpawnMetrics.observeExit` and
    `SpawnMetrics.observeExitStatus`.
[^owner-ruling-package]: Owner's ruling, 2026-12-26: `@effected/telemetry`
    is a shared package of pipeables and pure helpers, which reverses the
    2026-12-04 ruling against one; the ruling against a wrapper around
    `Effect.fn` or `Effect.withSpan` stands. See
    [the decision](../decisions/shared-telemetry-package.md).
[^owner-ruling-seal]: Owner's ruling, 2026-12-26, on
    [#1818](https://github.com/spencerbeggs/effected/issues/1818): every span
    site in the kit applies `SpanSeal.seal` or a veil inside the span.
[^span-seal]: `packages/telemetry/src/SpanSeal.ts` — `SpanSeal.seal`.
[^span-veil]: `packages/telemetry/src/SpanVeil.ts` — `SpanVeil.veil`, `SpanVeil.unveil` and
    `SpanVeil.unveiled`.
[^owner-ruling-output]: Owner's ruling on
    [#1678](https://github.com/spencerbeggs/effected/issues/1678),
    2026-12-10: errors stop carrying output in `message`, and the spans
    over output-valued successes still end with a stand-in, applied
    to `GitCommandError`, `ToolInstallerError`, `ArtifactError`,
    `ActionCacheError` and `LspProbe`'s `StreamEnded`, each as a behaviour
    break with a changeset and an upgrade-ledger entry. Its 2026-12-11
    follow-up extended it to every `LspTestError` reason, to
    `CatalogAssemblyError` and `BundlerError`, and to log lines inside a kit
    span, and had `Checkout` keep git's complaint in the runner log through
    `messageWithOutput()`.
