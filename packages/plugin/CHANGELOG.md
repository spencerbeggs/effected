# @effected/plugin

## 0.20.2

### Features

- The bundled `effected package build` accepts the `declarations` and `pureCalls` keys under `[package.build]`, and builds wildcard exports such as `"./*": "./src/*.ts"`. With no new key set and no wildcard export, build output is unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/mcp | dependency | updated | 0.22.1 | 0.22.2 |
| @effected/schemastore | dependency | updated | 0.39.1 | 0.39.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/mcp | dependency | updated | 0.22.0 | 0.22.1 |
| @effected/schemastore | dependency | updated | 0.39.0 | 0.39.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.20.0

### Breaking Changes

#### `CapturedSpan.exit` is required

- `CapturedSpan`, from `@effected/plugin/testing`, has the required field `exit`.

- **Migration:** code that builds a `CapturedSpan` by hand must add it, `Option.none()` for a span that has not ended.

### Features

- A captured span's `exit` is the `Exit` it ended with, the same object an exporter is given, so a test can prove that a secret is in neither the span's success value nor its cause. It is `Option.none()` while the span is open, as it is inside `onEnd` [#1819][#1819]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.40.2 | 0.41.0 |
| @effected/mcp | dependency | updated | 0.21.24 | 0.22.0 |
| @effected/schemastore | dependency | updated | 0.38.4 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

## 0.19.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/mcp | dependency | updated | 0.21.23 | 0.21.24 |

## 0.19.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/mcp | dependency | updated | 0.21.22 | 0.21.23 |

## 0.19.0

### Breaking Changes

#### `effected schema` exits `2` for a schema that cannot become a document

- A schema that does not convert, carries an undeclared annotation key, or generates something that is not JSON or nests too deeply now exits `2`, like a config that will not load. It exited `3` before. A file or validation-engine failure still exits `3`.

- **Migration:** scripts and CI steps that read exit `3` as any schema failure must also handle `2`.

### Features

- Reports give an unchanged schema its own mark, right-align times, file counts and sizes, and link rows in the live frame on a terminal that supports hyperlinks

### Bug Fixes

- A failed `effected schema` command prints the cause after the failure's message
- An action build that cannot use the build journal logs a warning naming the file [#1793][#1793]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.39.1 | 0.40.0 |
| @effected/mcp | dependency | updated | 0.21.21 | 0.21.22 |
| @effected/schemastore | dependency | updated | 0.38.3 | 0.38.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1793]: https://github.com/spencerbeggs/effected/pull/1793

## 0.18.0

### Features

- `SpanCapture.runForked` in `@effected/plugin/testing` runs an effect on its own fiber and gives `onEnd` an `interrupt()`, so a test can interrupt the effect as a chosen span ends [#1789][#1789]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.39.0 | 0.39.1 |
| @effected/mcp | dependency | updated | 0.21.20 | 0.21.21 |
| @effected/schemastore | dependency | updated | 0.38.2 | 0.38.3 |
| @microsoft/api-extractor | dependency | updated | ^7.61.1 | ^7.61.2 |

[#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

[#1789]: https://github.com/spencerbeggs/effected/pull/1789

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.14 | 0.39.0 |
| @effected/mcp | dependency | updated | 0.21.19 | 0.21.20 |
| @effected/schemastore | dependency | updated | 0.38.1 | 0.38.2 |
| @microsoft/api-extractor | dependency | updated | ^7.60.2 | ^7.61.1 |
| @tsdown/exe | dependency | updated | ^0.23.7 | ^0.23.11 |
| rolldown | dependency | updated | ^1.3.4 | ^1.5.1 |
| rolldown-plugin-dts | dependency | updated | ^0.30.2 | ^0.31.3 |
| tsdown | dependency | updated | ^0.23.7 | ^0.23.11 |
| @effect/tsgo | peerDependency | updated | ^0.74.0 | ^0.79.0 |

[#1767][#1767]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.16.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.13 | 0.38.14 |
| @effected/mcp | dependency | updated | 0.21.18 | 0.21.19 |

## 0.16.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.12 | 0.38.13 |
| @effected/mcp | dependency | updated | 0.21.17 | 0.21.18 |

## 0.16.0

### Features

#### `SpanCapture` runs a callback as a span ends

- `SpanCapture.run(effect, options?)` takes `SpanCaptureOptions { onEnd?: (span: CapturedSpan) => void }`, a synchronous callback the capture runs inside every captured span's `end`, before it records that end. A test can land something at the instant a span ends, such as interrupting a fiber, without hand-writing a counting tracer. The callback receives the span as it stood just before this end, so `timesEnded` is the count before it and `outcome` is `"unended"` on a first end. If it throws, the end is still recorded and the error then propagates out of `end`.

```ts
let fiber: Fiber.Fiber<unknown, unknown> | undefined;
const { spans } = yield* SpanCapture.run(
  Effect.gen(function* () {
    fiber = yield* Effect.forkChild(Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run")));
    return yield* Fiber.await(fiber);
  }),
  { onEnd: (span) => (span.name === "Jobs.step" ? fiber?.interruptUnsafe() : undefined) },
);
```

- A fiber the effect forks inherits the capture, so fork it inside the effect you pass to `run` and interrupt it from `onEnd`.

#### `SpanCapture.layerWith(options)`

- The layer form of the same options: `SpanCapture.layerWith({ onEnd })`. Each call makes a new layer, so bind the result to a `const` when more than one `provide` must see one capture.

- `SpanCaptureOptions` is exported from `@effected/plugin/testing`. `run(effect)` and `layer` are unchanged.

- Closes okfit ask A30. [#1759][#1759]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.11 | 0.38.12 |
| @effected/mcp | dependency | updated | 0.21.16 | 0.21.17 |
| @effected/schemastore | dependency | updated | 0.38.0 | 0.38.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.15.0

### Features

- `SpanCapture` from `@effected/plugin/testing` reports `timesEnded` on every captured span, so a test can assert that a span ended by hand ends exactly once. A `CapturedSpan` a test builds itself needs the field too [#1750][#1750]
- `@effected/plugin/testing/schema` validates a value against a JSON Schema document inside a test, with the engine `effected schema validate` runs. Provide `AjvInstanceValidator.layer` and call `InstanceValidator.validate`, in place of starting the `effected` command in a child process [#1750][#1750]

### Bug Fixes

- `@effected/plugin/tsconfig/effect.json` applies its `src` and test overrides when the checkout sits inside a directory whose name starts with a dot, such as a git worktree under `.claude/worktrees`. Test files there no longer fail on rules the preset relaxes for tests. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.10 | 0.38.11 |
| @effected/mcp | dependency | updated | 0.21.15 | 0.21.16 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.14.0

### Features

- `effected schema validate` and the `schema_validate` MCP tool validate against JSON Schema draft 2020-12 documents as well as Draft-07, chosen by the document's `$schema`. `effected schema check` and `build` still hold a published document to Draft-07

### Bug Fixes

- A document of any other draft is refused with a message that names the draft (`SchemaResolutionError`, exit `2`), instead of the generic `Instance validation engine failed` (exit `3`)
- A payload keeps its `$schema` when the document declares that property under `then`, `else` or `dependentSchemas`. It was stripped before, so a branch that required it failed [#1744][#1744]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.9 | 0.38.10 |
| @effected/mcp | dependency | updated | 0.21.14 | 0.21.15 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.13.0

### Features

#### `OtlpCollector.refusingEndpoint()` reads the server from context

- `@effected/plugin/testing` gains `OtlpCollector.layerServer(serverLayer)` and the service it provides, `OtlpCollectorServer`. The layer provides everything `serverLayer` provides, so `OtlpCollector.with` and `OtlpCollector.make` work under it unchanged, and beside that it keeps `serverLayer` itself. `OtlpCollector.refusingEndpoint()`, called with no argument, reads that layer from context, builds a server from it, reads its port and closes it, and answers the URL: a connection to it is refused, as with the argument form. A test that provides `OtlpCollector.layerServer(NodeHttpServer.layerTest)` no longer names the server a second time for its unreachable-collector case.

- `OtlpCollector.refusingEndpoint(server)` is unchanged.

#### `OtlpExportedSpan.raw` is typed

- `OtlpExportedSpan.raw` was `unknown` and is now `OtlpRawSpan`, a span object with the OTLP/JSON field names, every field optional. Its attributes are `OtlpKeyValue` values holding an `OtlpAnyValue`. All three types are exported from `@effected/plugin/testing`, so a test reads `span.raw.status?.code` or `span.raw.traceState` with no cast. [#1739][#1739]

#### `[action] manifest` in `effected.toml`

- An action whose `action.yml` lives outside its package, such as a repository-root manifest for a package in `action/`, can now be built:

```toml
[action]
manifest = "../action.yml"
```

- The path is confined to the workspace root. `runs.*` in that manifest resolve from its own directory, the persisted copy has them rewritten to the `dist/` beside it, and `--check` compares the rewritten copy. A path that leaves the workspace root exits 2 from `effected action build` and is refused by the `action_build` MCP tool, which names the key to fix. The published `schemas/1.0/config.json` accepts the new key. [#1739][#1739]

### Bug Fixes

#### `effected schema validate` keeps `$schema` for a union document

- The bundled `effected schema validate` and the `schema_validate` MCP tool no longer strip a payload's `$schema` when the document's root is a union (`anyOf` or `oneOf`) whose branches declare it, so a valid payload against such a document passes. [#1741][#1741]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.8 | 0.38.9 |
| @effected/mcp | dependency | updated | 0.21.13 | 0.21.14 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

[#1741]: https://github.com/spencerbeggs/effected/pull/1741

## 0.12.0

### Breaking Changes

#### `OtlpCollector.requests[].url` is the target as received

- `url` used to have its query string stripped. It is now the request target as received, a path plus any query string (an OTLP exporter sends none). The new `path` field is the path alone, with no query string.

- **Migration:** filter requests on `path`, not `url`.

### Features

#### Richer OTLP capture from `@effected/plugin/testing`

- `OtlpExportedSpan` gains `resource` (the exporting resource's attributes, such as `service.name`), `kind` (an `OtlpSpanKind`), `startTimeUnixNano`, `endTimeUnixNano` and `raw`, the span's object exactly as the decoded payload carried it
- `OtlpRequest` and `OtlpSpanKind` are now exported types of the entry
- `OtlpCollector.refusingEndpoint(server)` answers an OTLP endpoint URL that refuses connections, for a test of a program whose exporter cannot reach its collector. It builds the server in a memo map of its own, reads the port the system gave it, and closes the server before it answers, so a connection is refused at once on every platform [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.7 | 0.38.8 |
| @effected/mcp | dependency | updated | 0.21.12 | 0.21.13 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.37.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.11.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.6 | 0.38.7 |
| @effected/mcp | dependency | updated | 0.21.11 | 0.21.12 |
| @effected/schemastore | dependency | updated | 0.37.4 | 0.37.4 |

## 0.11.0

### Features

#### `OtlpCollector` in `@effected/plugin/testing`

- `OtlpCollector` is a real OTLP/HTTP JSON collector on a loopback port, for a test whose program exports from another process: a CLI, an MCP server or a language server started as a child, pointed at `collector.endpoint` through `OTEL_EXPORTER_OTLP_ENDPOINT`. `OtlpCollector.make` serves on the `HttpServer` the test provides, such as `NodeHttpServer.layerTest` from `@effect/platform-node`, for the life of the scope.

- `spans` and `logs` read what arrived at `/v1/traces` and `/v1/logs`, in arrival order, with every attribute flattened to its plain value. `requests` reads every request as it arrived.

- `spansUntil` and `logsUntil` wait for an export to arrive. They check the predicate at once and again on every request, never on a timer, and fail with `OtlpCollectorTimeout` once the timeout passes. The timeout is real time, so a test that waits on a child's export runs under `it.live`.

- `OtlpCollector.ancestorNames` and `ancestors` walk the collected spans' `parentSpanId` links, as `SpanCapture.ancestors` does in process.

- A gzip-compressed body is decoded. A body that is not JSON, such as protobuf, is answered `400` and kept nowhere.

- `OtlpCollectorTimeout`, `OtlpCollectorUntilOptions` and the `OtlpExportedSpan`, `OtlpExportedLog` and `OtlpAttributes` types are exported with it.

- Start the child with `PATH`, `OTEL_EXPORTER_OTLP_ENDPOINT` and what the test names, never a spread of the test process's environment, whose `OTEL_*` variables would point it elsewhere. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.5 | 0.38.6 |
| @effected/mcp | dependency | updated | 0.21.10 | 0.21.11 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.10.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.4 | 0.38.5 |
| @effected/mcp | dependency | updated | 0.21.9 | 0.21.10 |

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.3 | 0.38.4 |
| @effected/mcp | dependency | updated | 0.21.8 | 0.21.9 |

## 0.10.0

### Features

#### Span ancestry in `SpanCapture`

- `@effected/plugin/testing` gains `SpanCapture.ancestors(spans, span, options?)` and `SpanCapture.ancestorNames(spans, span, options?)`: the ancestors of a captured span, nearest first and root last, found by span id so two spans of one name are never confused. Pass `{ until: "Name" }` to stop at the first ancestor with that name. The walk never fails and never includes the span itself; it ends at a root, at a parent not among the captured spans, or at a span it has already passed.

```ts
import { SpanCapture } from "@effected/plugin/testing";
import { Effect } from "effect";

const program = Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run"), Effect.withSpan("Cli.main"));

const names = Effect.gen(function* () {
  const { spans } = yield* SpanCapture.run(program);
  const step = spans.find((span) => span.name === "Jobs.step");
  return step === undefined ? [] : SpanCapture.ancestorNames(spans, step);
  // ["Jobs.run", "Cli.main"]
});
```

- `CapturedSpan` gains `spanId`, `parentSpanId` and `kind`, the span's `Tracer.SpanKind`, so a test can assert a server or client span directly from `SpanCapture`. A `CapturedSpan` literal built by hand must now supply all three. The new `SpanAncestorsOptions` type is exported.

- Closes #1621.

#### Type assertions

- `assertSame<A, B>()` compiles only when `A` and `B` are exactly the same type, and `assertNotSame<A, B>()` only when they are not. The typecheck enforces them and they do nothing at run time. Sameness is core's `Types.Equals`, stricter than mutual assignability: `any` differs from `unknown`, a `readonly` property differs from a mutable one, and an optional property differs from a required one typed `| undefined`. A mismatch names both types through the exported `TypesDiffer` and `TypesMatch`.

```ts
import { assertSame } from "@effected/plugin/testing";
import { Effect, FileSystem } from "effect";

const load = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(path));

assertSame<Effect.Services<ReturnType<typeof load>>, FileSystem.FileSystem>();
```

- Closes #1622. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.2 | 0.38.3 |
| @effected/mcp | dependency | updated | 0.21.7 | 0.21.8 |
| @effected/schemastore | dependency | updated | 0.37.3 | 0.37.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.9.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.1 | 0.38.2 |
| @effected/mcp | dependency | updated | 0.21.6 | 0.21.7 |
| @effected/schemastore | dependency | updated | 0.37.2 | 0.37.3 |

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/mcp | dependency | updated | 0.21.5 | 0.21.6 |

## 0.9.0

### Features

#### `@effected/plugin/testing`

- A new entry exports `SpanCapture` and `MetricSnapshot`, test helpers that capture spans and read the metric registry. They run on the consumer's own `effect`, since a capturing tracer and a metric registry see only the copy that created them.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.37.1 | 0.38.0 |
| @effected/mcp | dependency | updated | 0.21.4 | 0.21.5 |
| @effected/schemastore | dependency | updated | 0.37.1 | 0.37.2 |

### Maintenance

- `effect` moves from `dependencies` to `devDependencies`; it stays an optional peer [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.8.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/mcp | dependency | updated | 0.21.3 | 0.21.4 |
| @effected/schemastore | dependency | updated | 0.37.0 | 0.37.1 |

## 0.8.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.36.1 | 0.37.0 |
| @effected/mcp | dependency | updated | 0.21.2 | 0.21.3 |
| @effected/schemastore | dependency | updated | 0.36.0 | 0.37.0 |

## 0.8.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.36.0 | 0.36.1 |
| @effected/mcp | dependency | updated | 0.21.1 | 0.21.2 |

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/mcp | dependency | updated | 0.21.0 | 0.21.1 |

## 0.8.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

#### `@effect/tsgo` is a required peer dependency

- `@effected/plugin` now declares `@effect/tsgo` as a required peer dependency (`^0.74.0`), because a consumer's `types:check` runs `effect-tsgo tsc --noEmit`. A project that installs `@effected/plugin` must also have `@effect/tsgo`. A repository on `catalog:effected` already gets it, at the exact version the catalog pairs with `typescript`; add `"@effect/tsgo": "catalog:effected:peers"` to a project that resolves its peers by hand.

### Features

#### Effect language service rule profile

- `@effected/plugin/tsconfig/effect.json` is the kit's rule profile for the Effect language service (`@effect/tsgo`), reachable through the existing `./tsconfig/*` export. It adds one `@effect/language-service` entry to `compilerOptions.plugins`: the `unstableApiUsage` and `experimentalApiUsage` rules are off, suggestions stay out of `tsc` output, warnings do not fail the exit code, and test files turn off the rules that only restate a type error. Its override patterns are rooted. Add it after the base preset through array `extends`:

```json
{
	"extends": ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"]
}
```

- Run the typecheck as `effect-tsgo tsc --noEmit`: an Effect error then fails it and a warning does not. Plain `tsc` ignores the profile's block. Because `compilerOptions.plugins` replaces on `extends`, a config that lists plugins of its own must copy this entry (#1484).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.34.3 | 0.35.0 |
| @effected/mcp | dependency | updated | 0.20.3 | 0.21.0 |
| @effected/schemastore | dependency | updated | 0.35.1 | 0.36.0 |

## 0.7.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.34.2 | 0.34.3 |
| @effected/mcp | dependency | updated | 0.20.2 | 0.20.3 |

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.34.1 | 0.34.2 |
| @effected/mcp | dependency | updated | 0.20.1 | 0.20.2 |

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/mcp | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/schemastore | dependency | updated | 0.35.0 | 0.35.1 |

## 0.7.0

### Breaking Changes

#### A config states drift rules, not `published`

- The carrier's `defineSchemastore` and the `effected schema` commands follow `@effected/schemastore`'s drift rules. A `published` key now fails to load, with a message naming `drift`. `--drift` takes `open`, `semantic` or `strict`. Replace `published: false` with `drift: "open"`, delete `published: true`, and write `drift: "allow"` as `drift: "open"`.

### Features

#### Name each keyword a schema change touches

- `DocumentDiff.changes(existing, next)` lists every keyword-level difference between two schema documents. Each `KeywordChange` gives the JSON pointer (`path`), the `keyword`, its `kind` (`annotation` or `contract`), the `change` (`added`, `removed` or `changed`) and, for a declared non-standard keyword, its `family`. It runs the same walk as `DocumentDiff.classify` and shares its keyword tables, so each entry's `kind` is how `classify` counts that difference. The list is capped (50 entries by default, set with `limit`), `total` counts every difference, and the walk stays linear in the size of the documents. `annotationEdits` lists every kind of annotation edit the walk found, past the cap too. `DocumentDiff.changesOfText(existing, next)` runs the same walk over two documents' JSON text and returns `Option.none()` when either side does not parse.

- `KeywordFamilies.familyOf(key)` returns the declared family of a keyword as an `Option` of `KeywordFamily` (`vscode`, `taplo`, `tombi`, `intellij` or `ai`). `@effected/plugin` re-exports the `KeywordFamily` type.

#### See what `effected schema` replaced

- Each `SchemaReport` in the `--format=json` document and in the `schema_check` / `schema_build` MCP result now has an optional `changes` field. It is present when `change` is `annotations` or `contract` and both documents parse. The human report lists up to ten of those changes under each `written`, `would write` and `DRIFT` line (for example `removed description (annotation) at /properties/name/description`), then a count of the rest. A lost `title` or `description` is therefore named even when the drift policy writes it freely. Exit codes and verdicts are unchanged.
- The root re-exports `ChangeRules`, `DriftPreset`, `ChangeAction`, `ChangeDecision`, `ChangeRulesInput` and `AnnotationEdit` for writing rules in a config. The new `--allow` flag and `allow` MCP parameter write one kind of change for one run.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.8 | 0.34.0 |
| @effected/mcp | dependency | updated | 0.19.9 | 0.20.0 |
| @effected/schemastore | dependency | updated | 0.34.1 | 0.35.0 |

## 0.6.14

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.7 | 0.33.8 |
| @effected/mcp | dependency | updated | 0.19.8 | 0.19.9 |
| @effected/schemastore | dependency | updated | 0.34.0 | 0.34.1 |

## 0.6.13

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.6 | 0.33.7 |
| @effected/mcp | dependency | updated | 0.19.7 | 0.19.8 |
| @effected/schemastore | dependency | updated | 0.33.2 | 0.34.0 |

## 0.6.12

### Documentation

- The README now tells bun users to declare `typescript` beside the carrier. bun hoists the `typescript@6` that `@microsoft/api-extractor` depends on and does not install the carrier's 7.x peer, so the bins fail to start with `ERR_MODULE_NOT_FOUND` for `typescript/ast` until the consumer declares it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.5 | 0.33.6 |
| @effected/mcp | dependency | updated | 0.19.6 | 0.19.7 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.2 |

## 0.6.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/mcp | dependency | updated | 0.19.5 | 0.19.6 |

## 0.6.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.4 | 0.33.5 |
| @effected/mcp | dependency | updated | 0.19.4 | 0.19.5 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.1 |

## 0.6.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.3 | 0.33.4 |
| @effected/mcp | dependency | updated | 0.19.3 | 0.19.4 |
| @effected/schemastore | dependency | updated | 0.33.1 | 0.33.1 |

## 0.6.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.2 | 0.33.3 |
| @effected/mcp | dependency | updated | 0.19.2 | 0.19.3 |

## 0.6.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.1 | 0.33.2 |
| @effected/mcp | dependency | updated | 0.19.1 | 0.19.2 |

## 0.6.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.33.0 | 0.33.1 |
| @effected/mcp | dependency | updated | 0.19.0 | 0.19.1 |

## 0.6.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/mcp | dependency | updated | 0.18.6 | 0.19.0 |

## 0.6.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.5 | 0.32.0 |
| @effected/mcp | dependency | updated | 0.18.5 | 0.18.6 |

## 0.6.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.4 | 0.31.5 |
| @effected/mcp | dependency | updated | 0.18.4 | 0.18.5 |

## 0.6.2

### Bug Fixes

- A `HostedSchema` built by `@effected/schemastore` now type-checks as an entry's `hosted` in a config built with `defineSchemastore` from `@effected/plugin`. The plugin inlines its own declaration of the class, and the class's two private members made it nominal, so `tsc` rejected the installed copy's value with `Types have separate declarations of a private property 'resolved'` even at the same version. The class now declares no private members. The runtime brand and the tool's version check still reject a value built by a different schemastore version.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.3 | 0.31.4 |
| @effected/mcp | dependency | updated | 0.18.3 | 0.18.4 |
| @effected/schemastore | dependency | updated | 0.33.0 | 0.33.1 |

## 0.6.1

### Bug Fixes

- Fixed `effected schema build` and `effected schema check` splitting a reused `identifier` into `X`, `X_1` and `X_2` `$defs` when run through the bundled carrier, for example behind `Schema.withDecodingDefaultKey` annotated at several sites. Published schemas reported false contract drift because the installed `@effected/schemastore` emitted a single definition. The output now matches `StoreDocument.fromSchemaResult` from the consumer's own `@effected/schemastore` (closes #1348).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.2 | 0.31.3 |
| @effected/mcp | dependency | updated | 0.18.2 | 0.18.3 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.33.0 |

## 0.6.0

### Features

#### The carrier bundles the tool

- The published `@effected/plugin` now carries the `effected` tool's kit closure and `effect` 4.1.4 inside its own files. Installing it no longer installs `@effected/*` packages or `effect` alongside it. `effect` is an optional peer, needed only for the config types a `schemastore.config.ts` imports.

#### The whole schemastore authoring surface from one import

- The root entry re-exports everything a `schemastore.config.ts` builds from, so a config imports from `@effected/plugin` and nothing else:

```ts
import { defineSchemastore, HostedSchema, SchemaTarget } from "@effected/plugin";
```

- The surface covers `defineSchemastore`, `HostedSchema`, `SchemaTarget`, `SchemaVersion`, `SchemaVersioning`, `DriftPolicy`, `KeywordFamilies`, `CatalogEntry`, `SchemastoreVersion` and their related types. `defineSchemastore` is the only define name. Every value built from here carries the version the tool was built against, so the tool's version check always passes for it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.1 | 0.31.2 |
| @effected/mcp | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |
| effect | dependency | updated | 4.1.3 | 4.1.4 |

## 0.5.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.31.0 | 0.31.1 |
| @effected/mcp | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/mcp | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/schemastore | dependency | updated | 0.32.0 | 0.32.0 |

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.29.1 | 0.30.0 |
| @effected/mcp | dependency | updated | 0.16.1 | 0.17.0 |
| @effected/schemastore | dependency | updated | 0.31.1 | 0.32.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.29.0 | 0.29.1 |
| @effected/mcp | dependency | updated | 0.16.0 | 0.16.1 |
| @effected/schemastore | dependency | updated | 0.31.0 | 0.31.1 |

## 0.4.0

### Breaking Changes

#### `[package.tsdoctor]` is `[package.bundle]`

- `effected package build` and the `package_build` MCP tool read the documentation-manifest table of `effected.toml` as `[package.bundle]`. The old `[package.tsdoctor]` table fails the build, and the error says it was renamed.

- The emitted sidecar and its source files are `bundle.json`, not `tsdoctor.json`

- A source file still named `tsdoctor.json` is not read, and the build warns `bundle-manifest-retired-source`

- Rename the table and `git mv` each `tsdoctor.json` to `bundle.json`

### Features

#### `@effected/plugin/env`

- An ambient, types-only declaration of `process.env.__PACKAGE_VERSION__`, the define every build sets. It replaces `@savvy-web/bundler/env`:

```ts
/// <reference types="@effected/plugin/env" />
```

- A package that does not set `noPropertyAccessFromIndexSignature` needs no reference, since the index signature already types the read.

#### `@effected/plugin/tsconfig/action.json`

- A tsconfig preset for GitHub Actions, a drop-in for `@savvy-web/github-action-builder/tsconfig/action.json`: ESNext modules with bundler resolution, `noEmit`, and excludes that resolve against the extending project. `effected action init` now scaffolds onto it. [#1310][#1310]

```json
{ "extends": "@effected/plugin/tsconfig/action.json" }
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/mcp | dependency | updated | 0.15.0 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.3.0

### Breaking Changes

- `typescript` (`7.1.0-beta || 7.1.1-rc || >=7.1.0 <8`) and `@types/node` are now peer dependencies. Install them alongside the plugin, or expect a peer warning

### Features

- `effected package build` now ships with the tool, replacing `@savvy-web/bundler`, and `effected action build` replaces `@savvy-web/github-action-builder`. The `effected-mcp` server gains the matching `package_build` and `action_build` tools
- Adds the tsconfig presets `@effected/plugin/tsconfig/ecma.json` and `@effected/plugin/tsconfig/root.json`

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/mcp | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/schemastore | dependency | updated | 0.30.0 | 0.31.0 |

### Other

- Upgrading: keep `@effected/plugin` as a root devDependency, never as a package's dependency
- Replace the `@savvy-web/bundler` devDependency and its `build:dev` / `build:prod` / `prepare` scripts with one `"build": "effected package build"` script, and move `savvy.build.ts` settings into `effected.toml`
- Build a GitHub Action with `effected action build` instead of `@savvy-web/github-action-builder` [#1249][#1249]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

## 0.2.0

### Features

- `defineSchemastore` is exported for typing a project's SchemaStore configuration.
- `@effected/plugin` now pins `@effected/cli`, `@effected/mcp` and `@effected/schemastore` to exact versions so the chain installs together. [#1233][#1233]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/mcp | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/schemastore | dependency | updated | 0.29.0 | 0.30.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

## 0.1.0

### Features

- New package: the effected carrier. Installing `@effected/plugin` provides the `effected` command and the `effected-mcp` server through bin shims that call `@effected/cli` and `@effected/mcp`, so `effected --version` ends with `via @effected/plugin <version>` and the `identity` MCP tool reports the carrier as its distribution. `PLUGIN_VERSION` is exported from the root.
- Install it as a root devDependency with `"@effected/plugin": "catalog:effected"`. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/cli | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/mcp | dependency | updated | 0.12.0 | 0.13.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229
