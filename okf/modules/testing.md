---
type: Module
title: "@effected/testing"
description: The workspace's private, never-published test kit — Depth, Corpus, Growth, SourceProcess, SpanCapture, MetricSnapshot, OtlpCapture, OtlpCollector, SpawnFaults, ModuleGraph, BuiltDeclarations and the assertSame and assertNotSame type assertions, the twelve primitives the kit's own test files share — with zero @effected dependencies of any kind, placed outside the layering so no library can take it at runtime; SpanCapture, MetricSnapshot, OtlpCollector and the two type assertions reach consumers inlined into @effected/plugin/testing.
status: draft
x-okfit-kind: package
resource: ../../packages/testing
tags:
  - testing
  - architecture
sources:
  - id: package-json
    resource: ../../packages/testing/package.json
  - id: package-claude-md
    resource: ../../packages/testing/CLAUDE.md
  - id: depth-ts
    resource: ../../packages/testing/src/Depth.ts
  - id: corpus-ts
    resource: ../../packages/testing/src/Corpus.ts
  - id: growth-ts
    resource: ../../packages/testing/src/Growth.ts
  - id: growth-control
    resource: ../../packages/testing/__test__/Growth.hostile.test.ts
  - id: growth-report
    resource: ../../lib/scripts/growth-report.ts
  - id: layers-json
    resource: ../../lib/configs/layers.json
  - id: turbo-json
    resource: ../../turbo.json
  - id: memfs-seed-test
    resource: ../../packages/memfs/__test__/integration/node-directory-seed.hostile.test.ts
  - id: span-capture-ts
    resource: ../../packages/testing/src/SpanCapture.ts
  - id: metric-snapshot-ts
    resource: ../../packages/testing/src/MetricSnapshot.ts
  - id: otlp-capture-ts
    resource: ../../packages/testing/src/OtlpCapture.ts
  - id: otlp-collector-ts
    resource: ../../packages/testing/src/OtlpCollector.ts
  - id: spawn-faults-ts
    resource: ../../packages/testing/src/SpawnFaults.ts
  - id: module-graph-ts
    resource: ../../packages/testing/src/ModuleGraph.ts
  - id: effected-toml
    resource: ../../packages/testing/effected.toml
  - id: testing-turbo-json
    resource: ../../packages/testing/turbo.json
  - id: plugin-effected-toml
    resource: ../../packages/plugin/effected.toml
  - id: owner-design
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-11-24T00:00:00Z
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T17:56:12Z
x-okfit-integrity:
  generated:
    body: c38fa3da80940be0
---

# @effected/testing

`@effected/testing` is the workspace's private test kit, at
`packages/testing`. It holds twelve primitives the kit's own test files
share — `Depth`, `Corpus`, `Growth`, `SourceProcess`, `SpanCapture`,
`MetricSnapshot`, `OtlpCapture`, `OtlpCollector`, `SpawnFaults`,
`ModuleGraph`, `BuiltDeclarations` (from `./declarations`) and
`TypeEquality`'s `assertSame` and `assertNotSame` —
so that how much input a test reads, which part of a corpus it runs, how a
scaling claim is measured, how a real child process runs a fixture over the
sources, how a test reads the spans and the metrics an effect emitted,
what an OTLP exporter would ship, in process or from a child process, and how a test pins a type exactly are each decided
in one place instead of once per
package.[^owner-design]

Which run a test file lands in is
[the test tiers decision](../decisions/vitest-test-tiers.md); how the
kit's tests are written is
[the testing standards](../conventions/testing-standards.md). This
concept covers only the package and what it exports.

## Private and never published

The manifest is `"private": true` with no `publishConfig`.[^package-json]
Every source manifest in this repository is private, and publishability is
`publishConfig.access === "public"`, so it is the missing `publishConfig`
that keeps this package off npm. Three things follow:

- It is not a member of the published `effected` catalog.
- It is not one of the kit's publishable packages, so it does not count
  toward the roster in [the Project concept](../project.md).
- It is workspace-only test support, and the package itself stays off
  npm.[^owner-design]

Four of its primitives do reach consumers, inside another package:
[`@effected/plugin`](plugin.md)'s `./testing` entry re-exports `SpanCapture`,
`MetricSnapshot`, `OtlpCollector` (with `OtlpCollectorTimeout` and the
exported-span and exported-log types it reads back) and the type assertions
`assertSame` and `assertNotSame`, and the plugin's build inlines their code and
declarations. There is one implementation of each, here, and
`@effected/plugin/testing` is its only public door. `Depth`, `Corpus`,
`Growth`, `SourceProcess`, `OtlpCapture`, `SpawnFaults`, `ModuleGraph` and
`BuiltDeclarations` are not re-exported.

## A build, for its declarations only

It has the two typecheck scripts, its own tests, and a `build`
script.[^package-json] The build exists for one reader: the plugin's
`./testing` partition lists this package in `bundledPackages`, and a
bundled workspace sibling's declarations are inlined from the sibling's
built `index.d.ts`, not from its source.[^plugin-effected-toml] With no
`publishConfig` the build writes the default single npm group and a
private manifest. `effected.toml` sets `meta = false`, because nothing
publishes from here and there is no API model to write.[^effected-toml]
Every other dependent still resolves the workspace link to `src/` and
needs nothing built.

`effect` is a peer here as well as a devDependency. The bundler keeps
external what a manifest declares and inlines the rest, so with `effect` a
devDependency alone this package's built declarations inlined all of
`effect`'s types, and the plugin's `testing.d.ts` inherited them as
forgotten exports. As a peer, the built declarations import `effect`.

The root `turbo.json`'s `build` inputs exclude `packages/testing/**`, so an
edit to the test kit does not change every package's build
hash.[^turbo-json] That exclusion would also hide this package's sources
from its own build and from the plugin's, and a negated pattern wins over
any positive one added beside it. So `packages/testing/turbo.json`
replaces the `build` task's `inputs` wholesale with the root list less the
exclusion.[^testing-turbo-json] The plugin's `build` runs `^build`, which
orders this package's build first and puts its hash in the plugin's.

## Zero @effected dependencies

**No `@effected/*` edge of any kind — runtime, peer or
dev.**[^package-claude-md] The edge to the plugin runs the other way: the
plugin devDepends on this package, never the reverse, and a devDependency
is the only kind the layering allows into an unconstrained package. A package whose tests need the kit takes it as
a devDependency (`workspace:*`), and each package's `types:check:src` chains
over `^types:check:src` ([the workspace](workspace.md)), so that graph must
stay acyclic. Any edge from the test kit back into the kit closes a
cycle through whichever package it names.

This is the same reasoning that binds [`@effected/memfs`](memfs.md),
recorded in
[the zero-edges decision](../decisions/memfs-zero-effected-edges.md):
a package every other package's tests consume cannot depend on any of
them.

That law binds memfs against the test kit too. `@effected/memfs` takes no
`@effected` dependency of any kind, `@effected/testing` included, so its
one growth check is a ratio written out by hand in a `.hostile.test.ts`
file, so the hostile tier runs it alone. Its clock read is allowed by name,
and the structural test's `HOSTILE_WITHOUT_GROWTH` exempts it from the rule
that a hostile file reaches `Growth` (#1420).[^memfs-seed-test]

## Outside the layering

`lib/configs/layers.json` lists `@effected/testing` under `unconstrained`,
beside the workspace root, the docs site, the scratchpad and the plugin's
tracking package.[^layers-json] Two things follow from that placement:

- The layering check passes. A workspace package the policy does not
  classify is itself an offence, so the package had to be placed
  somewhere.
- **No library can take it at runtime.** An edge into an unconstrained
  package from a layered one, through `dependencies`, `peerDependencies`
  or `optionalDependencies`, is an `intoUnconstrained` offence. The check
  does not read `devDependencies`, which is the only way in.

## What it provides

The package has no assertion library. `Corpus.pin` and
`Growth.assertOrder` throw through `node:assert/strict`, and callers keep
`assert.*` from `@effect/vitest` for everything else.[^package-claude-md]

### SourceProcess

`SourceProcess.run(script, { args?, env?, stdin? })` runs a TypeScript
fixture to its exit in a real child process and answers `{ exitCode,
stdout, stderr }`; a non-zero exit is data. The child is `node --import
<register> <script>`, where the register module (`src/register-ts.mjs`)
imports the workspace root's `tsx`, so a fixture imports any package's
`src/` with `.js` specifiers and nothing needs building. The child's
environment is `PATH` plus `env`, never the test process's, and stdin is
the given bytes then closed, or closed at once, so a child that reads it to
its end never waits on the test. `SourceProcess.command` is the same
command for a caller that needs the live handle, and
`SourceProcess.register` is the register module's path.

It requires `ChildProcessSpawner` in `R`, so the test provides
`NodeServices.layer` and this package imports no platform package;
`@effect/platform-node` is a devDependency for its own test only. It
replaced two copies of `register-ts.mjs` and their spawn helpers, in
`@effected/kit` and `@effected/cli-kit` (#1509 follow-up).

### SpanCapture

`SpanCapture` is a capturing tracer in two forms.[^span-capture-ts]
`SpanCapture.run(effect)` runs an effect under a fresh capture and answers
`{ exit, spans }`, never failing: the effect's own exit and a
`CapturedSpan` for every span it started, in start order, so a parent
comes before its children. `SpanCapture.layer` installs the tracer and
provides the service, whose `spans` and `find(name)` read the capture
while the program still runs.

A `CapturedSpan` has its `name`, its own `spanId` (which tells apart two
spans of one name), its parent span's name (`Option.none()`
for a root or external parent), `parentSpanId` (`Option.none()` for a root;
an external parent, such as one propagated from another process, has its id
here, no name in `parent`, and no captured span carrying it), `kind`
(the span's `Tracer.SpanKind`: `"internal"` unless it was started with
another, such as `"server"`), `sampled`
(core's decision, so it reflects
`Tracer.MinimumTraceLevel`), `attributes` and `outcome`: `"success"`,
`"failure"`, `"defect"`, `"interrupt"`, or `"unended"` for a span nothing
has ended. `exit` is the exit itself, `Option.none()` while the span is open:
the same object an exporter is given, so a test that a secret is absent from
what a span ended with needs no tracer of its own. A span's events are not
captured. `timesEnded` counts the ends: core's span ignores every end after
the first, so a second one shows nowhere else.

`SpanCapture.run(effect, options?)` and `SpanCapture.layerWith(options)`
take `SpanCaptureOptions`, whose `onEnd` is a synchronous callback run inside
every captured span's `end`, a second end included, before the capture records
that end (`SpanCapture.layer` is `layerWith({})`). It is given the span's
`CapturedSpan` as it stood just before: `timesEnded` is the count before this
end, and on a first one `outcome` is `"unended"` and `exit` is none. A throw from it leaves the
capture whole: the end is recorded in a `finally`, then the error is thrown on
from `end`, and under core's own span ending the program dies with it. It is
how a test acts at the instant a span ends (okfit's A30, which retired its
`makeEndCounter` helper).

`SpanCapture.runForked(effect, { onEnd })` is `run` with the effect on a child
fiber, and `onEnd` gets a second argument, `interrupt` (okfit's F12, whose
`interruptedAt` helper forked by hand in each test). The fiber hands itself
over through `Effect.withFiber` before its first span, so `interrupt` never
meets an unset fiber. The `exit` is the fiber's own, by `Fiber.join`, so it is
read after the finalizers. `onEnd`'s type is written inline and not exported,
because the published door is `@effected/plugin/testing`, which must list every
named type.

`SpanCapture.ancestors(spans, span, options?)` answers the ancestors of
`span` among one read of a capture, nearest first and root last, and
`SpanCapture.ancestorNames` answers their names, so "this span sits under
that one" is one `assert.include` and "nothing it opened descends from that
one" is one `assert.notInclude`. The walk follows each `parentSpanId` to the
span in `spans` that has it and ends at a span with no parent, at a parent
that is not in `spans`, at the first ancestor named `options.until` (which is
the last span answered), or at a span it has already passed. It never fails
and never includes `span` itself. Spans are matched by id, never by name.

- **It reads, and patches nothing.** The tracer hands core a `NativeSpan`
  that counts its ends, and keeps it; a read maps each kept span's `status` and attributes. That
  is what makes an unended span observable.
- **`run` does not go through `layer`.** Each call builds its own capture,
  so two runs in one test cannot share spans through layer memoization.
- **The service key is `@effected/testing/SpanCapture`.** It names where
  the implementation lives, and a consumer never writes it.

It is how a package test asserts the span names, levels and attributes the
[observability standards](../conventions/observability-standards.md)
require; the root telemetry-imports test lets this package install a
tracer for exactly that reason. It is also the published one: a consumer
imports it from `@effected/plugin/testing`, so its TSDoc is written for
that reader and its examples import from there.

### MetricSnapshot

`MetricSnapshot` reads the metrics an effect recorded, so a package test
asserts the instruments the
[observability standards](../conventions/observability-standards.md)
require. It imports `effect` alone.

- `MetricSnapshot.isolated(effect)` runs the effect against a fresh, empty
  `Metric.MetricRegistry`. The default registry is one process-wide map, so
  a value read from it carries every earlier test's updates. Each run of
  the wrapped effect gets its own registry, and the reads must run inside
  the wrap too.
- `MetricSnapshot.series(id)` answers every series of one instrument, in
  snapshot order, as `{ attributes, state }`, and `[]` when there is none.
- `MetricSnapshot.histogram(id)` answers the histogram state of the
  instrument's first series. It throws through `node:assert/strict`,
  failing the test, when the instrument has no series or is not a
  histogram.

It is published through `@effected/plugin/testing` too.[^metric-snapshot-ts]
The `node:assert/strict` import survives into the plugin's built entry as
a Node builtin, which costs a consumer nothing.

It replaced a copy of these three in sixteen `*.metrics.test.ts` files
(#1573). Three shapes stay local to their files because one file each
uses them: `@effected/walker` maps `series` to attributes alone,
`@effected/jwt` and `@effected/webhooks` sort `series` by the `outcome`
attribute, and `@effected/engine` reads one histogram per `outcome`
series.

### TypeEquality

`assertSame<A, B>()` compiles only when `A` and `B` are exactly the same
type, and `assertNotSame<A, B>()` only when they are not. Both are no-op
functions: the typecheck enforces them, and they do nothing at run time, so
a file that holds only assertions still needs one runtime test or vitest
collects nothing. Sameness is core's `Types.Equals`, composed here and not
redefined, which is stricter than mutual assignability: `any` differs from
`unknown` and from every other type, a `readonly` property from a mutable
one, and an optional property from a required one typed `| undefined`;
unions compare as sets.

A failure is on the call and names the types through the exported
constraint: `TypesDiffer<A, B>` for `assertSame`, `TypesMatch<T>` for
`assertNotSame`. Two cases cannot be named: `any` against a differing type
can only say that it does not satisfy `never`, and `assertNotSame<never,
never>` reports a missing argument. `assertNotSame` is the control that
shows a type distinguishes what it should. Kit test files pin a type
through these two rather than a local `Equals` alias plus an
`assertType` or a `const x: Equals<…> = true`: the copies in `cli-kit`,
`config-file`, `github-actions`, `images`, `jsonl` and `markdown` moved onto
them, and `images`' copy compared by mutual assignability, which the move
tightened to `Types.Equals`. The module is
`packages/testing/src/TypeEquality.ts`, pinned by
`packages/testing/__test__/TypeEquality.test.ts`, and both functions are
published through `@effected/plugin/testing`, so their TSDoc is written for
that reader.

### OtlpCapture

`OtlpCapture` is a loopback collector for core's OTLP JSON
exporter.[^otlp-capture-ts] `OtlpCapture.make()` gives a `layer`, an
`HttpClient` that answers `200 {}` and keeps each decoded body, to provide
to `Otlp.layerJson`, and `spans` and `logs` read back what was posted
(`OtlpExportedSpan`, `OtlpExportedLog`), with attributes flattened to plain
values. Its `requests` are `OtlpRequest`s whose `url` is the full URL the
exporter called and whose `path` is the path alone. It imports `effect` alone. It is how a test proves what an exporter
would ship off the machine: `@effected/kit`'s `TelemetryRedaction` tests in
kit, cli-kit and mcp-kit read it. It stays workspace-only.

### OtlpCollector

`OtlpCollector` is a real OTLP/HTTP JSON collector on a loopback port, for
a test whose program exports from another process: a CLI, an MCP server or a
Language Server started as a child and pointed at `endpoint` through
`OTEL_EXPORTER_OTLP_ENDPOINT`.[^otlp-collector-ts] `OtlpCollector.make` (scoped)
and `OtlpCollector.with(use)` require `HttpServer` in `R` and serve on it, so
a test provides the platform's server, `NodeHttpServer.layerTest` from
`@effect/platform-node` (it listens on `127.0.0.1` on a port the system
picks); the collector holds the server's one handler, so each collector gets
its own server. Every `POST` is answered `200 {}` and kept, gunzipped first
when the exporter compressed it; a body that is not JSON (protobuf) is
answered `400` and kept nowhere, and any other method `405`. Its members
are `endpoint`, `requests` (each an `OtlpRequest`: `url`, the request target
as received, which carries a query string only if the sender added one and
an OTLP exporter adds none; `path`, the target with no query, which is what a
test filters on; and the decoded `body`), `spans` and `logs` (what arrived at
`/v1/traces` and `/v1/logs` so far, in arrival order, attributes flattened), and
`spansUntil` and `logsUntil(predicate, { timeout })`, which check the
predicate at once and again on every arriving request, never on a polling
timer, and fail `OtlpCollectorTimeout` (naming every span name or log body
that had arrived) once the timeout passes. The statics `ancestors` and
`ancestorNames` walk the exported spans' `parentSpanId` links as
`SpanCapture.ancestors` does in process; the walk is
`src/internal/ancestors.ts`, shared with `SpanCapture`, and the decoders
(`exportedSpans`, `exportedLogs`) are shared with `OtlpCapture`.

An `OtlpExportedSpan` carries, beside its name, ids, status, attributes and
events, the flattened attributes of the `resource` it was exported under
(`service.name`, `service.version`; `{}` when the payload carried none), its
`kind` as an `OtlpSpanKind` (the `Tracer.SpanKind` names, plus `unspecified`
for `0`, a missing kind or an undefined number), `startTimeUnixNano` and
`endTimeUnixNano` as `bigint` (`0n` when unreadable), and `raw`, the span's
object exactly as the decoded payload carried it, for a field the shape does
not read (#1691). `raw` is typed `OtlpRawSpan`: the OTLP/JSON span fields
(`traceId`, `traceState`, `parentSpanId`, `flags`, `links`, `events`,
`status`, the dropped counts) all optional, with `OtlpKeyValue` and
`OtlpAnyValue` for attributes and an index signature for anything else; it
is read, never validated (#1731).

`OtlpCollector.refusingEndpoint(server)` answers an endpoint URL that refuses
connections, for a test of an exporter that cannot reach its collector. It
builds the given server layer (`NodeHttpServer.layerTest`) in a memo map of
its own, so it never shares a server the test provides elsewhere, reads the
port, and closes the server's scope before it answers. When it succeeds
nothing listens on the port, so a connection is refused at once on every
platform; the port is free again, so a test uses the URL at once and asserts
that the export failed, never which error code.

`OtlpCollector.refusingEndpoint()` is the context form (#1730), so one
provided layer serves `with`, `make` and the refused endpoint. Core's
`HttpServer` exposes only `serve` and `address`, so a context `HttpServer`
cannot open and close a server of its own; the context form therefore reads
the server LAYER instead. `OtlpCollector.layerServer(serverLayer)` provides
everything `serverLayer` provides (built once) plus `OtlpCollectorServer`, a
service holding `serverLayer` with the requirements it had at provide time
already supplied (`Layer.succeedContext` of the captured context), typed
`Layer<HttpServer, unknown>`. The no-argument form builds that layer exactly
as the argument form does and turns its build failure into a defect: the
same layer built once already when the test provided it.

`NodeHttpServer.layerTest` declares `FileSystem`, `Path` and an
`HttpClient` but no `ChildProcessSpawner`, so a test whose child the test
spawns merges `NodeServices.layer` beside it. The merge builds the platform
services once: `layerTest` is built from the same `NodeServices.layer`, and
a layer is memoized by reference within one provide. It imports
`effect`, `effect/http` and `effect/net`, and it is published through
`@effected/plugin/testing`, so its TSDoc is written for that reader. Pinned
by `packages/testing/__test__/OtlpCollector.test.ts` over a real child
(`__test__/fixtures/otlp-child.mts`).

### ModuleGraph

`ModuleGraph` is the one import-graph walker the kit's `entrypoints` and
`subpaths` tests share.[^module-graph-ts] `ModuleGraph.walk(entry, options?)`
follows relative imports from a source or built entry and answers `{ modules,
packages, imports }`: every module read (absolute paths, sorted), every bare
specifier they load (sorted), and each module's own specifiers. In
`packages` a core Effect module's subpath (`effect/Schema`: PascalCase, one
segment deep) is reported as `effect` by `ModuleGraph.foldCoreModule`, so
"reaches only effect" holds under
[subpath imports](../conventions/effect-modules-by-subpath.md); a grouped
subpath (`effect/http`) and `imports` stay as written. Each file is
lexed first, with comments, strings, templates and regular-expression
literals blanked, so a specifier quoted in a TSDoc example, a string or a
comment is never an edge; a specifier is a literal after `from`, a
side-effect `import`, or inside `import(...)` or `require(...)`. The options
are `extension: ".ts"` (read a relative `.js` as its source, for a `src/`
walk), `dynamic: false` (drop `import()`), `typeImports: false` (drop
`import type` and `export type` statements) and `read`, which swaps the disk
for `ModuleGraph.files(record)`, the in-memory reader a mutation control
walks. A module it cannot read throws, so a broken link never reads as
clean. `ModuleGraph.specifiers(text)` answers one module's specifiers.

`packages` is the reachable closure a dependency check reads ("does the
root entry reach `yaml`?"); walk with `typeImports: false` for what loads at
run time alone. `ModuleGraph.nodeImports(graph)` answers each `node:`
specifier the walk reached as `<module>: <specifier>`, modules sorted, so a
workerd entry's guard asserts `[]` and a failure names the offending module;
`@effected/git`'s `commit-entry` and `@effected/workspaces`' `schema-entry`
tests read it in place of their own copies (#1723). The published
counterpart, for a consumer's own suite, is `@effected/workspaces/testing`'s
`ImportGraph.reachability` and its `specifiers` and `packages`.

It replaced the hand-copied walkers in the `app`, `changesets`, `cli-kit`,
`commands`, `config-file`, `crypto`, `http`, `jsonl`, `jwt`, `kit`, `lsp`,
`markdown`, `mcp-kit`, `npm`, `pnpm`, `s3`, `schema-org`, `walker` and
`webhooks` tests (#1718). It imports `node:fs` and `node:path` and stays
workspace-only.

### SpawnFaults

`SpawnFaults.dyingFinalizer(spawner, { defect?, when? })` wraps a
`ChildProcessSpawner` layer, a `ScriptedSpawner`'s or a platform one, so
the scope of each spawn (each `when` picks, every one when omitted) holds
one more finalizer, which dies as the scope closes.[^spawn-faults-ts] Core
then elects the spawn's failure to a defect beside the finalizer's, which
is the path on which a command failure must still be classified and kept
out of a span; the commands, npm and workspaces span tests read it. It
imports `effect` alone and stays workspace-only.

### Depth

`Depth` reads `EFFECTED_TEST_DEPTH`, which is `sample` or `full`. Unset
means `sample`. Any other value throws, the empty string too, because a
mistyped depth read as `sample` would pass as the full run it was meant
to be.[^depth-ts]

- `Depth.current` is the depth in the environment, read on every access.
- `Depth.pick({ sample, full })` returns the value for the current
  depth. It is what a test uses for a run count or a grid size.
- `Depth.whenFull(run)` runs `run` at full depth and does nothing at
  sample depth. It is for an assertion that is only true of a whole
  corpus and is not a count, such as "this setting changes the number of
  findings".
- `Depth.parse(raw)` is the parser itself.

### Corpus

`Corpus` selects the inputs a corpus test reads.[^corpus-ts]

- `Corpus.select(all, { sample })` returns every entry at full depth and
  only the named entries at sample depth, in corpus order. It refuses a
  sample name the corpus lacks, **at both depths**, so a renamed or
  deleted fixture fails the sample run instead of quietly shrinking it.
  It also refuses an empty sample and a repeated name.
- `Corpus.pin(actual, expected, { label? })` asserts exact equality at
  full depth only. An exact corpus count is a fact about the whole
  corpus, so at sample depth it asserts nothing.

Both take an optional `depth` that overrides the environment, which is
how the package's own tests exercise each side.

### Growth

`Growth` is the one scaling-ratio measurement: `Growth.measure`,
`Growth.assertOrder` and `Growth.cpuNow`.[^growth-ts] A growth check
replaces an absolute elapsed-time ceiling with a ratio between two input
sizes, which holds on a slow runner where a ceiling does not.

Both take `make(size)`, which builds the input and returns the work to
time, so building is not timed. `Growth.measure(make, { from, factor?,
bound })` returns the ratio, both timings and a detail string for a
message. `Growth.assertOrder(make, { from, order })` fails when work grows
faster than `order`; a factor other than 4 needs an explicit `bound`.

The policy is fixed in the package, not chosen per call site:

| Setting | Value |
| --- | --- |
| Sizes compared | `from` and `from × factor`, factor 4 by default |
| Clock | CPU time of the process, user plus system, not wall time |
| Samples per size | the fastest of five, per round |
| Floor | a sample under 5 ms is a batch of repetitions |
| Rounds | while the ratio is at or over the bound, at least three and until they have spent two seconds of CPU |
| Run limit | the first run at each size is stopped after 20 s of elapsed time (`runLimitMs`) and fails the check |
| Bound, order 1 (linear reads about 4) | ratio under 10 |
| Bound, order 2 (quadratic reads about 16) | ratio under 32 |

These properties of the measurement matter to a caller:

- **It stops early on a hopeless ratio.** A ratio at eight times its bound
  is not measured again, and a size that has been sampled for over a
  second is not sampled again in the round. A regression to exponential
  work therefore fails in about the time of two runs of the slow size,
  where three rounds of five samples took minutes. The cost is that a
  first round that noisy fails without a retry; the control's quadratic
  (16 against 10) and cubic (64 against 32) sit well inside eight times.
- **It outlasts the compiler.** A run is slow until V8 has optimized it. On
  Linux one linear shell parse read 3.5 ms as the large size of a check and
  0.65 ms as the small size of the next, so the ratio was over 10 with
  nothing wrong. Two things answer that (#1688). An over-bound ratio is
  measured again for two seconds of CPU, not three rounds alone. And the
  hostile tier runs its workers with `--no-concurrent-recompilation`, which
  `vitest.config.ts` sets and the control pins: with it V8 optimizes on the
  main thread, so no sample is taken while another thread is still
  compiling and none is charged that thread's CPU. Over 111 shell units
  timed in one round on Linux, the worst ratio of a pass was 10.9 to 16.5
  without the flag and 6.3 to 7.4 with it, and quadratic work read about 16
  either way.
- **It keeps the collector out of the ratio.** The tier also sets
  `--max-semi-space-size=128`. A parse that holds more than the default
  young generation has its live objects copied again and again, so
  markdown's `[a](<b` cost 0.66 µs a unit at 5,000 units and 1.25 at
  160,000, and a flat 0.6 to 0.7 with the larger one. Over the shell,
  markdown, kit, commands and package-json checks on macOS, those reading
  over 6 fell from 19 to 6 and the worst from 9.3 to 7.2.
- **It cannot hang.** vitest's timeout cannot interrupt a synchronous call,
  so work that turned quadratic at a large size used to run for minutes.
  The first run at each size goes through a `node:vm` script with a
  timeout, the one watchdog that ends a synchronous call from inside its
  process. The limit is a backstop, never the bound a check passes or
  fails on (#1722).
- **It keeps each run's result.** Every run's return value is stored where
  the rest of the program could read it. A call whose result nothing reads
  is one the optimizer may drop once the loop is hot, and a dropped call
  times as nothing. The work `make` returns should therefore return what
  it computed.
- **It never passes vacuously.** A workload still under the floor after
  200,000 repetitions throws as unmeasurable instead of reporting a ratio
  of clock noise.
- **It refuses cached work, not a pause.** A first run of five
  milliseconds or more that is fifty times slower than every later run
  did its work once and cached it, and the check throws. One pause on
  that run, such as a full collection of memory an earlier test let go,
  reads the same, so the first run of a fresh `make(size)` is timed too
  and the work counts as cached only when that run is as slow again. A
  cache held by the returned work is rebuilt by a fresh `make`; a cache
  keyed on the input's content is already hidden by the warm-up run.

**Sizing.** Choose the smallest `from` whose run does real work: tens of
thousands of characters for a scan. A short run is repeated until it can
be timed, so a larger input adds no accuracy, and it makes a quadratic
regression take minutes to report where a small one fails in seconds. A
large input also crosses the size where the memory a run holds costs more
than the run, and that size differs by machine: parsing a megabyte of
`$((` read 4.2 times the quarter megabyte on macOS and 11.9 times on a
Linux runner, against a bound of 10.

**The report.** A pass says nothing of a check's margin. With
`EFFECTED_GROWTH_REPORT` naming a file, or `report` passed in the
options, `Growth.measure` appends each measurement to it as one JSON
line: the call site, the sizing, the bound, the ratio, both timings and
the rounds taken. `lib/scripts/growth-report.ts` prints the checks
nearest their bounds, one row per call site and sizing with its worst
ratio, and `pnpm ci:test:hostile` (`lib/scripts/ci-hostile.ts`) prints that
table, and adds it to the job summary, on every run, pass or fail.[^growth-report] A check over about
70% of its bound on the runner is the next to fail one run in a few;
measure it at a smaller size.

Its own tests, `Growth.hostile.test.ts`, are the positive control for
every growth check in the kit: a linear workload passes order 1, a
quadratic one fails it, and a cubic one fails order 2.[^growth-control] A
ratio check that a quadratic implementation passes proves nothing, so the
bound is shown to reject a known-bad workload on the same runner, in the
same tier, as the real checks. When that runner cannot tell linear from
quadratic, the control fails and says so. The same file pins that a test
in a hostile file gets the hostile tag's one-minute timeout.

## Not the ./testing subpaths

Several kit packages export a `./testing` subpath, for example
`@effected/cli-kit/testing` ([cli-kit](cli-kit.md)). Those are
**consumer-facing** test helpers for the package that exports them: they
publish with it and a downstream application imports them.
`@effected/testing` serves this workspace's own tests and never
publishes.[^package-claude-md] The names collide; the artifacts do not.
`@effected/plugin/testing` is the one such subpath whose code comes from
here.

[^package-json]: `packages/testing/package.json` — `"private": true`, no
    `publishConfig`, `types:check` and `build` scripts, and `effect` as a
    peer.
[^package-claude-md]: `packages/testing/CLAUDE.md` — the zero-edges rule,
    the no-assertion-library rule and the distinction from the
    `./testing` subpaths.
[^depth-ts]: `packages/testing/src/Depth.ts` — `parse`, `current`, `pick`
    and `whenFull`.
[^corpus-ts]: `packages/testing/src/Corpus.ts` — `select` and `pin`.
[^growth-ts]: `packages/testing/src/Growth.ts` — the constants, `kept`,
    the early exit in `measure`, and the remarks on `Growth`.
[^growth-control]: `packages/testing/__test__/Growth.hostile.test.ts` —
    the linear, quadratic and cubic controls, the early-exit test and the
    hostile-tag timeout test.
[^layers-json]: `lib/configs/layers.json` — the `unconstrained` list.
[^turbo-json]: `turbo.json` — `!$TURBO_ROOT$/packages/testing/**` in the
    `build` task's `inputs`.
[^memfs-seed-test]: `packages/memfs/__test__/integration/node-directory-seed.hostile.test.ts`
    — the hand-written ratio and the comment that gives the reason.
[^span-capture-ts]: `packages/testing/src/SpanCapture.ts` — `run`, `layer`,
    `ancestors`, `ancestorNames`, `CapturedSpan` and `SpanOutcome`.
[^metric-snapshot-ts]: `packages/testing/src/MetricSnapshot.ts` —
    `isolated`, `series` and `histogram`.
[^otlp-capture-ts]: `packages/testing/src/OtlpCapture.ts` — `make`,
    `OtlpExportedSpan`, `OtlpRawSpan`, `OtlpKeyValue`, `OtlpAnyValue`, `OtlpSpanKind`, `OtlpRequest` and `OtlpExportedLog`.
[^otlp-collector-ts]: `packages/testing/src/OtlpCollector.ts` — `make`,
    `with`, `layerServer`, `refusingEndpoint` (both forms), `OtlpCollectorServer`, `spansUntil`,
    `logsUntil`, `ancestors` and `ancestorNames`.
[^spawn-faults-ts]: `packages/testing/src/SpawnFaults.ts` —
    `dyingFinalizer`.
[^module-graph-ts]: `packages/testing/src/ModuleGraph.ts` — `walk`,
    `specifiers`, `foldCoreModule` and `files`.
[^effected-toml]: `packages/testing/effected.toml` — `meta = false`.
[^testing-turbo-json]: `packages/testing/turbo.json` — the `build` task's
    `inputs`.
[^plugin-effected-toml]: `packages/plugin/effected.toml` — the `./testing`
    override and its `bundledPackages`.
[^owner-design]: The design the repository owner approved for the test
    kit on 2026-11-24: the package's name, its private status, and the
    three primitives it holds.
[^growth-report]: `lib/scripts/growth-report.ts` — `summarize`, and `runHostile` in `lib/scripts/ci-hostile.ts`.
