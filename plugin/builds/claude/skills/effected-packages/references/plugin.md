# @effected/plugin

The carrier of the `effected` tool: installed so its two bins arrive, and exporting
the authoring surface of a `schemastore.config.ts`. It is an application package rather than a library.

## Install

The one tool package a consumer installs, as a root devDependency:

```json
{
  "devDependencies": {
    "@effected/plugin": "catalog:effected"
  }
}
```

`catalog:effected` comes from `@effected/pnpm-plugin-effected`, which also hoists
this package publicly so its bins resolve from any workspace package, not only
the root. The tool is built into the package: the kit packages, `effect` and the
pure JS beneath them are inlined, so an install fetches none of them and no
catalog round or `effect` override reaches the tool. What it still installs is the
build toolchain (`tsdown`, `rolldown`, API Extractor and their kin), `jiti`, Ink and
React. `typescript` is a peer (`7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`), which the
build needs, `@effect/tsgo` is a peer, which `types:check` runs as
`effect-tsgo tsc`, and `effect` an optional one, for the types of the config surface
and for `@effected/plugin/testing`, which runs on your project's `effect`.
Do not install `@effected/cli`, `@effected/mcp` or `@effected/engine`
directly. `@effected/mcp` alone also works when only the MCP tools are wanted.

## What it provides

- **`effected`** — the command. `effected --version` prints
  `effected <version> via @effected/plugin <version>`; `--help` lists the command
  tree. `effected schema build|check|validate` publishes and drift-checks
  SchemaStore documents (see [cli.md](./cli.md); the procedure is the
  [SchemaStore schemas](../../effected-tool/references/schemastore.md) page). `effected package build` builds a
  library into `dist/prod`, and `effected action build` bundles a GitHub Action
  into `dist`; both are configured by `effected.toml`. `effected action init`
  scaffolds a new action's `[action]` tables, `action.yml`, entry and tsconfig.
- **`effected-mcp`** — the stdio MCP server: an `identity` tool reporting the
  tool version, the carrier, and the resolved `effect` version, and the
  `schema_check`, `schema_validate`, `schema_build`, `package_build`, `action_build` and `action_init` tools (see
  [mcp.md](./mcp.md)). The effected agent
  plugin launches it, and falls back to a one-off run of `@effected/mcp` with the
  install line printed when the bin is not installed.

Each bin is a shim calling its front end's `main()` with
`distribution: { name: "@effected/plugin", version }`. The front ends declare the
same bin names so each also installs alone; the carrier's shims are the ones a
carrier install runs.

## A repository that runs its own bins from source

Consuming `@effected/plugin` from the registry runs a built bin and needs none of this. A repository whose root depends on **its own** carrier through `workspace:*` runs that carrier's bins from source, with two rules:

- **The bin registers tsx itself.** `.bin/<tool>` under a hook, an MCP loader or a bare shell has no `nodeOptions`, so the bin file carries the guarded import (see [CLIs](../../effect-cli-and-mcp/references/cli.md)'s [bin-only-package](../../effect-cli-and-mcp/references/cli/bin-only-package.md)), with `tsx` as a root devDependency. The contract: a SOURCE bin self-registers tsx; a BUILT bin's self-registration branch is dead, and in a linked workspace that built bin still imports siblings from source, so a test that spawns a built bin in the workspace passes `--import <absolute file URL of tsx>` (as the kit's own `packages/cli/__test__/e2e/*.e2e.test.ts` do); an installed consumer needs nothing.
- **Every `.tsx` file starts with `/** @jsxRuntime automatic */`.** tsx applies one tsconfig per process, found from the working directory, so a linked package's JSX can compile to classic `React.createElement` and a TTY run of a live view fails with `React is not defined` while a captured run stays green. A tsconfig setting depends on where the process starts, and the pragma does not. The kit tracks no `.tsx` under `packages/*/src`, so it is not exposed.
- **`nodeOptions: --import=tsx` in `pnpm-workspace.yaml` is repo-global.** Every process a pnpm script starts inherits it, and a tool that loads its own bundles can break: `rspress build` is the known case. The escape is `NODE_OPTIONS=` at the front of that script. A `pnpm install` started from a script or `pnpm exec` needs the same escape: with no `node_modules`, the inherited `--import=tsx` kills the Node process that loads pnpmfiles before tsx is installed. So does a root `claude` or `copilot` script, which would otherwise hand the value to a whole agent session: write it as `NODE_OPTIONS= claude …`. A root `build` script also uses `--filter=!docs` when a website package has its own `build` task.

## Exports

- **The config authoring surface**, from the tool's own copy of
  `@effected/schemastore`: `defineSchemastore` (`defineConfig` under the tool's
  name, the default export of `schemastore.config.ts`), `HostedSchema`,
  `SchemaTarget`, `SchemaVersion`, `SchemaVersioning`, `DriftPolicy`,
  `KeywordFamilies`, `CatalogEntry`, `SchemastoreVersion` and their types. The
  names are flat: `HostedSchema`, `CatalogEntry` and `SchemaTarget` are each a
  type and a value, so `HostedSchema.github(...)` answers a `HostedSchema`, where
  `@effected/schemastore` has a module of that name holding both. A
  value built from here carries the tool's version stamp, so it passes the
  version check; the check reads each schema's `hosted` value apart from the
  config, so one from a separately installed `@effected/schemastore` passes
  only at the same version, even inside a config built here. A repository with only
  `@effected/mcp` installed imports `defineConfig` from
  `@effected/schemastore/SchemastoreConfig` instead.
- **`@effected/plugin/tsconfig/ecma.json`, `action.json` and `root.json`** — the tsconfig
  presets a package, an action or the workspace root extends: `"extends": "@effected/plugin/tsconfig/ecma.json"`.
  `action.json` is the one for a GitHub Action: `bundler` resolution and `noEmit`, no `incremental`
  and no build-info file under `dist/` (the bundle is the shipped artifact).
- **`PLUGIN_VERSION`** — the package's own version, replaced at build.
- **`@effected/plugin/testing`** — `SpanCapture` and `MetricSnapshot`, the test helpers for
  a program's spans and metrics, `OtlpCollector` for what a spawned child exports (below), and `assertSame` / `assertNotSame`, which pin
  a type exactly ([the effect-testing house conventions](../../effect-testing/references/house-conventions.md)).
- **`@effected/plugin/testing/schema`** — `AjvInstanceValidator` and `InstanceValidator`, to validate a
  value against a JSON Schema document inside a test instead of starting `effected schema validate`; `InstanceValidator.noop`, `makeTest` and `layerTest` are its doubles
  ([recipe](./schemastore.md#validate-an-instance-against-a-document-in-a-test)).

Nothing else belongs here; shared logic lives in `@effected/engine`.

## Test helpers: `@effected/plugin/testing`

```ts
import { MetricSnapshot, OtlpCollector, SpanCapture } from "@effected/plugin/testing";
```

Assert the spans and metrics a program emits. Never hand-write a `Tracer.make`
or a registry helper for this, a test of what a span's exit holds included
([span exits](../../effect-testing/references/span-exits.md)).

- **`SpanCapture.run(effect)`** — `Effect<{ exit, spans }, never, R>`. Runs the
  effect under a fresh capturing tracer and never fails: `exit` is the effect's
  own exit, `spans` every span it started, in start order (a parent before its
  children). Each call captures on its own.
- **`SpanCapture.layer`** — `Layer<SpanCapture>`. Installs the tracer and
  provides the service: `yield* SpanCapture` gives `spans` (an effect, a fresh
  snapshot per read) and `find(name)` (the first span of that name, as an
  `Option`). Use it to read a span that is still open or to capture across
  several effects. Provide it per test: shared by a suite, it accumulates every
  test's spans.
- **`CapturedSpan`** — `name`, `spanId`, `parent` (the parent span's name as an
  `Option`, none for a root or an external parent), `parentSpanId` (the parent's
  id as an `Option`, none for a root; an external parent has its id here and no
  name in `parent`), `kind` (the span's `Tracer.SpanKind`, `"internal"` unless
  it was started with another, such as `"server"`), `sampled` (core's decision, so it
  reflects `Tracer.MinimumTraceLevel` and the span's `level`), `attributes` (a
  `ReadonlyMap`), `outcome`, `exit` (`Option<Exit>`, the object an exporter is
  given, `Option.none()` while the span is open) and `timesEnded` (how many times the span was ended;
  core's span ignores every end after the first, so "ended exactly once" is
  `timesEnded === 1`).
- **`SpanCapture.run(effect, { onEnd })`** and **`SpanCapture.layerWith({ onEnd })`**
  — `onEnd` (`SpanCaptureOptions`) is a synchronous callback the capture runs
  inside every span's `end`, a second end included, before it records that end.
  It gets the `CapturedSpan` as it stood just before: `timesEnded` is the count
  before this end and `outcome` is `"unended"` on a first one. Never
  hand-write a counting `Tracer.make` for this. When `onEnd` throws, the end is recorded all the same and the error
  is thrown on from `end`, so the program dies with it. `layerWith` makes a new
  layer per call: one capture is shared by the effects under one
  `Effect.provide` of it, and two provides capture apart.
- **`SpanCapture.runForked(effect, { onEnd })`** — `run` on a fiber of its own,
  with `onEnd(span, interrupt)`. Call `interrupt()` when `span.name` is the one
  you want, to land an interruption at the instant that span ends; never fork
  by hand and keep the fiber for this. That end is recorded, and the fiber
  stops at its next interruptible step. `exit` is the forked fiber's own, read
  after its finalizers: assert `Exit.hasInterrupts(exit)`, because an effect
  with no step left can still succeed.
- **`SpanCapture.ancestors(spans, span, options?)`** — the ancestors of `span`
  among one read of `spans`, nearest first and root last, matched by span id, so
  two spans of one name are never confused. The walk ends at a root, at a parent
  missing from `spans` (external, or from another capture), at the first
  ancestor named `options.until` (answered as the last one), or on a cycle; it
  never fails and never includes `span`. **`SpanCapture.ancestorNames`** answers
  their names: "X is under Y" is
  `assert.include(SpanCapture.ancestorNames(spans, x), "Y")`, "nothing X opened
  descends from Y" is `assert.notInclude`, and "X's root is Y" is
  `assert.strictEqual(SpanCapture.ancestorNames(spans, x).at(-1), "Y")`.
- **`SpanOutcome`** — `"success"`, `"failure"` (a typed failure), `"defect"`,
  `"interrupt"`, or `"unended"` for a span nothing has ended. A span is recorded
  when it starts, so an unended one is still there. An exit holding several
  reasons reads as the first of failure, defect and interrupt it holds.
- **`MetricSnapshot.isolated(effect)`** — runs the effect against a fresh, empty
  `Metric.MetricRegistry`, a new one on every run. Wrap the whole test body, the
  code under test and the read together.
- **`MetricSnapshot.series(id)`** — every series of one instrument, in
  registration order, each `{ attributes, state }` (`MetricSeries`). An
  instrument nothing updated yields `[]`.
- **`MetricSnapshot.histogram(id)`** — the state of the histogram's first
  series. It fails the test when the instrument has no series or is not a
  histogram.
- **`OtlpCollector.make`** — `Effect<OtlpCollector, never, HttpServer | Scope>`.
  A real OTLP/HTTP JSON collector for a program that exports from a **child
  process**, which `SpanCapture` cannot see. It serves on the `HttpServer` in
  `R`: provide `NodeHttpServer.layerTest` from `@effect/platform-node`
  (`127.0.0.1`, a port the system picks). Hand `endpoint` to the child as
  `OTEL_EXPORTER_OTLP_ENDPOINT`. `spans` and `logs` read what arrived
  (`OtlpExportedSpan`: `name`, `spanId`, `parentSpanId`, `status`, `attributes`,
  `events`; `OtlpExportedLog`: `body`, `severityText`, `attributes`), and
  `spansUntil(predicate, { timeout })` / `logsUntil` wait for an export,
  event-driven, failing `OtlpCollectorTimeout` (real time: `it.live`).
  `OtlpCollector.with(use)` scopes one to a callback, and
  `OtlpCollector.ancestors` / `ancestorNames` walk `parentSpanId` as
  `SpanCapture`'s do. A gzip body is decompressed; a body that is not JSON is
  answered `400` and kept nowhere. Testing a spawned bin end to end, its
  environment included, is
  [spawned processes](../../effect-testing/references/spawned-processes.md).

```ts
import { assert, it } from "@effect/vitest";
import { SpanCapture } from "@effected/plugin/testing";
import { Effect, Option } from "effect";

it.effect("records the failing step under its parent", () =>
  Effect.gen(function* () {
    const { spans } = yield* SpanCapture.run(
      Effect.fail("boom").pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run")),
    );
    assert.deepStrictEqual(
      spans.map((span) => [span.name, span.parent, span.outcome]),
      [
        ["Jobs.run", Option.none(), "failure"],
        ["Jobs.step", Option.some("Jobs.run"), "failure"],
      ],
    );
  }),
);
```

Both `SpanCapture` forms replace the tracer for the program under test, so
nothing is exported while a capture is installed. The `telemetry` skill's
reading page has a test that asserts spans and metrics together.

**The entry runs on your `effect`, never the copy inside the tool.** A capturing
tracer and a metric registry see only the `effect` that made them, so
`@effected/plugin/testing` imports `effect` as a package and the plugin installs
none: it peers `effect` optionally. The rules:

- **Declare `effect` in the package whose tests import the helpers.** That
  package imports `effect` itself, so it already does.
- **A pnpm workspace with the plugin as a root devDependency needs nothing
  more while the workspace holds one `effect` version.** pnpm gives the plugin
  the `effect` a workspace package declares, even when the root declares none.
- **When workspace packages hold different `effect` versions, also declare
  `@effected/plugin` in each package that imports `@effected/plugin/testing`.**
  pnpm then installs the plugin once per `effect`, each on its package's copy.
  With the plugin at the root alone, the helpers get one of the versions, and a
  package on another one runs them on a second copy of `effect`.

The package ships `THIRD_PARTY_LICENSES.txt`, the notices of everything built into it.
