# @effected/commands

## 0.26.0

### Features

- `ScriptedSpawner`'s `ScriptResult` gains `signal`, which scripts a process that a signal ended: `exitStatus` resolves to `Signaled` and `exitCode` fails with a `PlatformError`, as a platform backend reports one

### Maintenance

- The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.25.0

### Features

#### `@effected/commands/node-bounded`

- A new subpath exports `runBounded`, which runs one command to completion under a deadline with its captured output capped and returns a value saying how it ended (`Exited`, `Killed`, `TimedOut`, `Stopped` or `SpawnFailed`). It imports only `node:` built-ins, so a hook or launcher can use it without loading the Effect runtime.

```ts
import { runBounded } from "@effected/commands/node-bounded";

const result = await runBounded("git", ["status", "--porcelain"], { timeoutMs: 30_000 });
if (result._tag === "Exited" && result.code === 0) console.log(result.stdout);
```

- Closes #1561, with the `@effected/git` and plugin changes. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.24.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.commands` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.commands.Module.operation`: `Run.collect` is now `effected.commands.Run.collect`. Span attributes and log annotations move to `effected.commands.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :-- | :-- |
| `command` | `effected.commands.command` |
| `argc` | `effected.commands.argument_count` |
| `tool` | `effected.commands.tool_name` |
| `source` | `effected.commands.tool_source` |
| `runOnce.key` | `effected.commands.run_once_key` |
| `runOnce.outcome` | `effected.commands.run_once_outcome` |

- For a command run through a shell (`shell: true` or a shell path), `effected.commands.command` is the fixed marker `(shell)` instead of the command line, which could carry secrets.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### Features

- New metrics `effected.commands.spawn.count` (child processes that ended, tagged `exit_class`: `zero`, `nonzero`, `signal` or `cancelled`) and `effected.commands.spawn.duration` (seconds from spawn to end) [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.23.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

#### ScriptedSpawner handles report an exit status

- A `ScriptedSpawner` handle now carries `exitStatus`, which core's `ChildProcessSpawner` handle requires: it resolves to an `Exited` status holding the scripted exit code (or never, under `hang: true`), the same code `exitCode` resolves to. A scripted run never ends on a signal.

## 0.22.0

### Breaking Changes

- The yarn case is removed from `LocalExec`: `Launcher` is `npm`, `pnpm` or `bun`, and `LocalExec`'s prefixes no longer cover yarn.

## 0.21.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.20.1

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.20.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.19.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### ScriptedSpawner records Redacted arguments

- `SpawnRecord.args` is now `ReadonlyArray<CommandLine.Word>` (`string | Redacted<string>`) and `SpawnRecord.env` values may be `Redacted<string>`. A `Redacted` argument stays the `Redacted` object, so a record never holds a secret as text; code that treats `args` as `string[]` stops compiling. Normalise with `args.map(String)` or assert on the `Redacted` itself. A `SpawnScript` still receives `ReadonlyArray<string>` and sees `"<redacted>"` for a `Redacted` argument. `Run.extendEnv` also accepts `Redacted` values. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.18.0

### Features

- `Run.bytes` returns a command's stdout undecoded, NULs and invalid UTF-8 kept, with `Run.text`'s exit, timeout and capture semantics. Redaction scrubs stderr and errors, never the returned bytes.

- `Run.setKillOptions` is a dual combinator that sets `killSignal` and `forceKillAfter` on any command, pipelines and `ResolvedTool` commands included. `forceKillAfter` bounds a timeout against a tool that ignores SIGTERM.

- `LocalExec.command(launcher, binary, args, { kind, cwd })` builds a ready core command from the canonical prefix table; an empty or flag-like binary throws.

- `RunOnce` gains a serialize-only `mode`: every caller runs the work in turn under the lock and no done marker is read, trusted or written.

- Closes #1138. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.17.0

### Features

- `RunOnce` is a cross-process run-once lock with a sync driver (`runSync`, `commandSync`, hosts from `./node-sync`) and an Effect driver (`RunOnce.run`, needing `FileSystem` and `ProcessLiveness`). Stale owners are taken over through a breaker file, and a wait timeout falls through as `RanUnserialized`. `windowsVerbatimArguments` is passed through to `spawnSync`.
- `PrebuiltBinary.resolveSync` resolves a platform package from `optionalDependencies` and fails with `unsupportedTarget`, `notInstalled`, `binaryMissing` or `unresolvable`; `./node-sync` supplies `nodePrebuiltHost`.
- `LocalExec.parse(argv)` is the inverse of `LocalExec.prefixes`.
- `ModuleResolution` (`./node-sync`) resolves a package from a given root, detects a stale install and loads through an injectable importer.

### Bug Fixes

- `RunOnce.run` could delete a rival's live lock after a non-EEXIST create failure. It now removes only a file it created, and no driver deletes after a failed write any more: a half-written lock is left to be taken over once older than `staleMs`. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.16.0

### Features

#### Synchronous tool discovery

- `makeToolDiscoverySync` builds a `ToolDiscoverySync` for callers that have no Effect runtime. It gives the same answers and the same caching as `ToolDiscovery`. It is configured with `ToolDiscoverySyncOptions` and a `SyncSpawn` function that returns a `SyncSpawnResult`, and it reports a `ToolSyncResolutionFailure` when a tool cannot be resolved.

- The new `@effected/commands/node-sync` subpath exports `nodeSpawnSync`, the Node `SyncSpawn` implementation.

#### Tool preference and argv

- `Tool.prefer` and `ToolPreference` choose between a project-local and a global tool. The default is local.
- `ResolvedTool.argv()` returns the argument vector that runs the resolved tool, launcher prefix included (`["pnpm", "exec", "biome", …]` for a local copy), for handing a command line to another runner.
- `LocalExec.contextFor()` returns the execution context for a known package manager as a plain value, optionally scoped to a directory.

### Bug Fixes

- A project-local probe now needs exit code 0 to count as found. Previously any tool read as locally present wherever the launcher (pnpm, npx, yarn, bun) existed, because `pnpm exec missing --version` starts and exits 1. Tools that were wrongly reported as local now fall through to the global probe or report as missing. Global probes are unchanged. Because a launcher returns the same exit code for a missing tool and for a tool that rejects its arguments, the probe's arguments must also succeed locally: a presence-only probe still runs `--version`, and `VersionNone` gains an optional `flag` for a tool that rejects it (`VersionNone.make({ flag: "--help" })`).

### Refactoring

- `Redaction.apply`, `applyArgs` and `scrubArgs`, `Retry.isTransient` and `transient`, and `Run.stream` are now static methods, and `Run.collect` and its siblings carry real signatures in the published declarations. Call shapes are unchanged. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.15.1

### Bug Fixes

- `VersionJson` tool-version probes decode stdout through Schema instead of `JSON.parse`, and follow only own properties, so a polluted prototype can no longer answer as a version. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.15.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.14.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.13.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.12.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.11.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.11.0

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

## 0.10.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.9.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.8.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.7.2

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.7.1

### Other

- `Run.collect`'s TSDoc now states which arms of its error union are reachable under which options: a no-options call has exactly two failure modes (`CommandFailedError` kind `"spawn"`, `CommandOutputError` kind `"tooLarge"`), setting `timeout` adds kind `"timeout"`, kind `"nonZero"` never fires from `collect` (a non-zero exit is a result), and kinds `"notJson"` / `"schema"` are exclusive to `Run.json` / `Run.jsonLine`. Kind `"spawn"` is documented as the catch-all it is — it absorbs every `PlatformError`, including one raised after the child started. `Run.collectTee` shares that reachability, but notes the tee adds a second *source* for `"spawn"`: a failing `Stdio` sink. The union stays as-is; this is the documentation fix issue #653 proposed so consumers can see at a glance what a catch must actually handle. [#710][#710]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#710]: https://github.com/spencerbeggs/effected/pull/710

## 0.7.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.6.1

### Documentation

- Documents `Run.collect` as the kit's one spawn-and-collect implementation: the public, maintained, bounded-memory alternative to hand-rolling a triple-collect (stdout, stderr, exit code) for a subprocess. `@effected/git`'s README now points consumers here for a git command `Git` itself does not expose, rather than at `@effected/git`'s own private `internal/run.ts`, which stays a deliberately parallel, unexported implementation (#628). [#654][#654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#654]: https://github.com/spencerbeggs/effected/pull/654

## 0.6.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.1

### Bug Fixes

- `Run.jsonLine` now scans stdout lines from the end and takes the first line that both parses as JSON and decodes under the schema, instead of requiring the last non-empty line to decode. A child that writes after its payload — for example a pnpmfile hook logging from `process.on("exit", ...)` — no longer displaces the payload and fails the parse.
  - Noise is tolerated on both sides of the payload; any run whose last non-empty line decodes behaves exactly as before
  - When multiple lines decode, the last one wins — shape consumer schemas as a discriminated envelope (a required `ok` literal) so accidental log lines cannot satisfy them
  - When nothing decodes, the typed `CommandOutputError` keeps its near-miss diagnostics: kind `schema` with the last JSON-parseable line's decode failure as `cause` when at least one line parsed, kind `notJson` only when no line anywhere was JSON — exit code and both redacted streams still carried as context [#293][#293]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#293]: https://github.com/spencerbeggs/effected/pull/293

## 0.3.0

### Features

- Added `Run.jsonLine(command, schema, options?)`, a framing variant of `Run.json` for a child process that reports through a single JSON protocol payload on its final stdout line.

  Unlike `Run.json`, which parses the whole of stdout and requires a zero exit, `Run.jsonLine` takes the last non-empty stdout line — tolerant of noise before it, such as a subprocess-loaded hook's own logging — and parses it regardless of exit code, since a protocol payload typically discriminates success in-band.
  ```ts
  import { Run } from "@effected/commands";
  import { Schema } from "effect";

  const Payload = Schema.Struct({ ok: Schema.Boolean });

  const result = yield* Run.jsonLine(ChildProcess.make("node", ["script.js"]), Payload);
  ```
  `CommandOutputError` also gains optional `exitCode`, `stderr` and `stdout` context fields (`stderr`/`stdout` redacted), populated when `Run.jsonLine` fails so the exit code and captured streams are available as diagnostic evidence when no usable payload arrives.

  Both additions are additive; no existing surface changed. [#288][#288]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#288]: https://github.com/spencerbeggs/effected/pull/288

## 0.2.1

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.0

### Breaking Changes

- `ExecContext` gains a required `scriptPrefix: ReadonlyArray<string>` field —
  the argv prefix that runs a `package.json` script (`["npm", "run", "--"]`,
  `["pnpm", "run"]`, `["yarn", "run"]`, `["bun", "run"]`). Any code constructing
  `ExecContext.make(...)` directly must now supply it; code going through
  `LocalExec.layer(launcher)` gets it automatically.
  ```ts
  // Before
  ExecContext.make({ label: "pnpm", prefix, dlxPrefix, directory });

  // After
  ExecContext.make({ label: "pnpm", prefix, dlxPrefix, scriptPrefix, directory });
  ```

### Features

- `LocalExec.scriptPrefix(launcher)` returns just the script-runner prefix for
  a launcher.
- `LauncherPrefixes` is now exported, so a consumer can hold or pass the whole
  `{ prefix, dlxPrefix, scriptPrefix }` record without re-deriving its shape.
- `ExecContext.applyScript(command)` runs a `package.json` script by name,
  mirroring `apply` and `applyDlx`.

npm's script prefix is `["npm", "run", "--"]`, not `["npm", "run"]` — a bare
`npm run <script> --flag` silently claims `--flag` for npm itself instead of
forwarding it to the script; the other three launchers forward post-script
arguments without the extra `--`.

### Documentation

- `Run`'s class remarks now document that `Run.text` and `Run.lines` trim
  whitespace (not just a trailing newline), alongside the existing exit-code
  split between `Run.collect`/`exitCode`/`succeeds` (result-based) and
  `Run.text`/`Run.lines` (typed-failure-based). Output where leading whitespace
  is data — `git status --porcelain`'s status column — should be read from
  `Run.collect`'s untrimmed `stdout` instead. [#191][#191]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.1.0

### Features

- First release. Structured command running and CLI tool discovery over Effect
  core's `ChildProcessSpawner` — this package owns no subprocess vocabulary and
  no spawner backend; it adds the outcome, the policy and the tool-discovery
  layer on top of core's own `ChildProcess.Command`.
  ### `Run` — typed command output
  `Run.collect` / `Run.exitCode` / `Run.succeeds` report a non-zero exit as a
  result; `Run.text` / `Run.lines` / `Run.json` treat it as a typed
  `CommandFailedError`. `Run.extendEnv` merges environment variables onto a
  command **without** dropping the inherited parent environment (`PATH`,
  `HOME`, …) — the trap a bare core `setEnv` falls into. `Run.stream` and
  `Run.detach` round out the surface, plus `Redaction` (secret scrubbing by
  value or by flag heuristic) and `Retry` (transient-failure vocabulary for
  `Effect.retry`).
  ### `ToolDiscovery` — find a tool and know which one you got
  ```ts
  import { LocalExec, Run, Tool, ToolDiscovery } from "@effected/commands";
  import { NodeServices } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const program = Effect.gen(function* () {
    const discovery = yield* ToolDiscovery;
    const biome = yield* discovery.resolve(Tool.named("biome"));
    return yield* Run.text(biome.command("check", "."));
  });

  const AppLayer = ToolDiscovery.layer.pipe(
    Layer.provide(LocalExec.layerFor("pnpm", { directory: "/repo" })),
    Layer.provide(NodeServices.layer),
  );
  ```
  Presence is decided by whether the process ran, not by its exit code, so a
  tool whose `--version` exits 1 still counts as found. `LocalExec` is the
  narrow contract a workspace tool (`@effected/workspaces`) implements to teach
  `ToolDiscovery` how to run a package manager's own binaries.
  ### `ScriptedSpawner` — a public test double
  `ScriptedSpawner.make(script)` provides core's `ChildProcessSpawner` from a
  scripted response list and records every spawn (command, args, cwd, env,
  whether `unref` ran) for assertions in a consumer's own test suite. [#180][#180]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180
