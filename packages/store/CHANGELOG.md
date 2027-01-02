# @effected/store

## 0.28.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.28.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.28.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.27.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/sql-sqlite-node | dependency | updated | 4.2.1 | 4.2.2 |

[#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.27.2

### Bug Fixes

- The warning `Cache.degrading` logs takes its `error.type` annotation from the rule the rest of the kit uses: the failure's `_tag`, else its class name, else `_OTHER`. A failure that names no type was annotated `unknown` before [#1744][#1744]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1744]: https://github.com/spencerbeggs/effected/pull/1744

## 0.27.1

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.27.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.store` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.store.Module.operation`: `Cache.get` is now `effected.store.Cache.get`. Span attributes and log annotations move to `effected.store.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `migrator_table`, `adopted_count` and `imported_count` are now `effected.store.migrator_table`, `effected.store.adopted_count` and `effected.store.imported_count`

- The migration keys `migration_id`, `migration_name`, `latest_migration_id` and `latest_migration_name` are unchanged, so they still match the records of Effect's SQL `Migrator`

- The degraded-cache warning no longer annotates a rendered `cause`: the annotation is the semantic-convention `error.type` (the failure's tag), and the cause travels as the log record's own cause

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### Features

- New metric `effected.store.cache.lookups`, a counter of cache lookups tagged `hit` [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.26.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.25.1

### Documentation

- `Store.fromMigratorRecord` states the id `0` disagreement correctly: effect/sql's `Migrator` runs a migration with id `0`, while `Store` ids are positive integers, so such a record still dies at `Store.layer`

## 0.25.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.24.1

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.24.0

### Breaking Changes

- `AtomicDirectory`, `AtomicDirectoryError` and `AtomicDirectoryFiles` are removed from `@effected/store` and now live in `@effected/files`, with no re-export shim (#1234).

- Add `@effected/files` and change the import: [#1237][#1237]

```ts
// before
import { AtomicDirectory } from "@effected/store";
// after
import { AtomicDirectory } from "@effected/files";
```

### Documentation

- The `onConnect` option (#1182) on `Store.layerSqlite` and `Cache.layerSqlite` now shows how to run several pragmas by sequencing the statements, where the first failure fails the layer. [#1239][#1239]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.23.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.22.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.21.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.20.0

### Features

- `Store.migrateOnce(options)` runs a database's migrations once per process, shared across independent runtimes and keyed on the parent directory's real path plus the migration set. A failed run is not cached. It deduplicates; it is not a lock.
- `Store.fromMigratorRecord(record)` converts an effect/sql `Migrator.fromRecord`-style record into `StoreMigration`s.

### Bug Fixes

- Error messages no longer throw when an underlying error's `message` or `cause` getter throws. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.19.0

### Features

#### `AtomicDirectory.write`

- `AtomicDirectory.write(root, files)` replaces the directory at `root` with exactly `files`, so a reader sees the old tree or the new one and never a partial write. `files` is any iterable of relative path and content pairs: a `Map`, tuples, or `Object.entries(record)`. It needs `FileSystem` and `Path` from your platform layer. Closes #144.

```ts
import { AtomicDirectory } from "@effected/store";

yield* AtomicDirectory.write(
  "/var/cache/app/left-pad",
  new Map([["package.json", "{}"], ["lib/index.d.ts", "export {};"]]),
);
```

- The new tree is staged in a sibling directory and renamed into place. Between the two renames `root` briefly does not exist, so treat absence as a cache miss; the renames are uninterruptible, so a fiber interrupt cannot widen that window. Run one writer per `root`. A run that crashed between the renames is repaired by the next call, which puts the old tree back under `root` before it stages. Failures are `AtomicDirectoryError`, which carries the `operation` that failed (`validate`, `clear`, `stage`, `write`, `promote` or `cleanup`), the `path` and the `cause`.

### Documentation

- The README describes how to test a service built on `Store`: run the real implementation over `Store.layerTest`'s in-memory SQLite through a `layerMemory()` factory instead of writing a hand-rolled double. [#1098][#1098]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.18.0

### Breaking Changes

- Rollback tombstone rows in `_store_meta` are now decoded when read. An unreadable key (not a positive integer of up to 16 digits) or value (not JSON of the form `{ at: string, snapshots: Record<string, string | null> }`) fails as a typed `StoreError` with `operation: "setup"` or `"migrate"`, naming the key and the issue. Previously garbage JSON was a defect and a non-numeric key was silently ignored.

### Bug Fixes

- `StoreError.message` now joins the cause chain (driver summary plus the innermost SQLite text) for every cause, not only `SqlError`. [#1091][#1091]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.17.1

### Bug Fixes

- Cache tags decode through a Schema codec. A tags column holding a mixed-type JSON array (for example `["a", 1]`) now decodes to an empty list instead of keeping its string elements, the same as any other corrupt column. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.17.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.16.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.15.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.14.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.13.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.13.1

### Bug Fixes

- `Store.layerSqlite`, `Store.layerSqliteAs`, `Cache.layerSqlite` and `Cache.layerSqliteAs` now re-raise the SQLite driver's typed setup failures (opening the database, configuring it, switching to WAL) as `StoreError` / `CacheError` with operation `"setup"`. A database whose parent directory does not exist now fails with a typed error instead of dying as a defect. Closes #932.
- The SQLite driver now retries a contended first WAL switch within `busyTimeout`, so the first-open warm-up workaround for concurrent processes is no longer needed. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.13.0

### Features

#### Keyed SQLite stores

- `Store.layerSqliteAs` and `Cache.layerSqliteAs` open a SQLite store under your own service key.
- `Store.sqlClient` exposes the `SqlClient` behind a keyed store.
- `onConnect` runs once per connection, for pragmas and similar setup.

#### Migrator ledger adoption and mirroring

- `adoptMigratorLedger` imports an existing `effect/sql` Migrator ledger one time, honouring its rollback history. It is SQLite only and refuses with typed errors when it cannot adopt safely.
- `mirrorMigratorLedger` keeps the Migrator ledger in step both ways for matching rows, and records rollback tombstones so a mirrored import cannot resurrect a rolled-back migration.
- Both options are typed `boolean | { table }`; `false` turns them off.

#### Observability

- Debug logs now report `Running migration`, `Migrations complete`, `Adopted migrator ledger` and `Imported migration`.
- `StoreError.message` includes the cause's innermost message, and `StoreError.operation` gains `"adopt"`.

### Bug Fixes

- Concurrent openers no longer run the same migration twice: each migration is re-checked under `BEGIN IMMEDIATE`.
- Rollback now records history in a lazily created `_store_meta` table.

### Documentation

- Documents a first-open WAL lock limit: simultaneous first opens of one database can hit `SQLITE_BUSY`. Warm the database up with a single open, retrying only that open, before sharing it. [#933][#933]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#933]: https://github.com/spencerbeggs/effected/pull/933

## 0.12.0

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

## 0.11.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.10.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.9.0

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

## 0.8.1

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.8.0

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

## 0.7.0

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

## 0.6.0

### Features

#### `Cache.degrading` — an opt-in degrade-to-miss posture

- Wraps any `Cache` layer so a **construction** failure yields a working, empty cache instead of failing the layer: reads miss, writes are discarded, and the new `CacheShape.degraded` field reads `true`.

```ts
import { Cache } from "@effected/store";

const CacheLayer = Cache.degrading(Cache.layerSqlite({ filename: "cache.db" }));
```

- An unreachable or corrupt cache is a cache miss, and must not fail a build that would otherwise succeed. Written inside each service method, that posture holds only while the layer is built inside those methods — hoisting construction to the runtime, an ordinary performance fix, moves the failure to runtime build time where it aborts the whole program. Nothing about that change looks behavioural, and a suite that never fails construction cannot catch it.

- Two details are easy to get wrong by hand, and both are handled here:

- **Defects are caught.** `SqliteClient.layer` reports its most common construction failure — a `filename` whose parent directory does not exist — as a defect rather than a typed failure, so a failure-only catch misses exactly the case this exists for.

- **Interruption is not caught.** Interruption is the caller shutting down, not a broken cache; swallowing it would hand a working cache back to a fiber that was meant to stop.

- **Interruption wins on overlap.** When a cause carries both a construction failure and an interrupt — parallel layer construction where one branch fails and another is interrupted — the interrupt path is taken and the failure is not reported. Correct, since a shutting-down fiber must not be handed a working cache, but worth knowing: the failure that also occurred will not appear in the re-raised cause.

- This is **opt-in and not the default**. A consumer that wants a cache problem to be fatal, or that wants a narrower per-operation posture with the layer left fatal, keeps exactly that by not calling it. The existing constructors' typed error channels are unchanged.

#### `CacheShape.degraded`

- New field on the service shape, `false` for every real cache. Without it a cold cache and a broken one are indistinguishable, since every read misses either way. It is a plain field rather than a `CacheEventPayload` member because degradation is decided at construction, before any subscriber exists, and the `events` hub does not replay. The construction failure is also logged once at warning level with its cause.

- A consumer hand-implementing `CacheShape` — rather than getting it back from `layer`, `layerSqlite`, `layerTest`, or `Cache.degrading` — must add `degraded` to compile against this release. [#581][#581]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#581]: https://github.com/spencerbeggs/effected/pull/581

## 0.5.0

### Features

- `Store.layerSqlite` and `Cache.layerSqlite` gain two options:

- `client` — an `Omit<SqliteClientConfig, "filename" | "transformResultNames" | "transformQueryNames">` passthrough to `SqliteClient.layer`, for tuning the underlying SQLite driver. `filename` stays owned by the layer, and the two name-transform options stay excluded — they would silently rewrite the migration ledger's own column names.

- `checkpointOnClose` — registers a `PRAGMA wal_checkpoint(TRUNCATE)` finalizer that runs before the driver closes the connection, folding the WAL into the main database file eagerly. Useful when another process may open the file right after this scope closes. The checkpoint is best-effort: a failure never turns a clean shutdown into a failed one. [#517][#517]

```ts
const StoreLayer = Store.layerSqlite({
	filename: "state.db",
	migrations,
	client: { readonly: false },
	checkpointOnClose: true,
});
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#517]: https://github.com/spencerbeggs/effected/pull/517

## 0.4.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 |  |
  | @effect/sql-sqlite-node | dependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.0

### Features

- ### `Cache.through` — read-through caching in one call
  `get` → decode → on miss fetch → encode → `set` was roughly twenty-five lines every consumer wrote for itself. It is now one:
  ```ts
  const members = yield* Cache.through("team:platform", Schema.fromJsonString(Members), {
  	ttl: "1 hour",
  	tags: ["team"],
  })(fetchMembersFromApi);
  ```
  `Cache.throughVerbose` returns `{ value, hit }` for callers that need to say *(cached)* in their output — previously only reachable by subscribing to the `CacheEvent` PubSub and correlating by key, which is a telemetry channel being used as a return value.

  Two policies the package now owns rather than leaving to each consumer:
  - **A stored value that fails to decode is a miss, not a failure.** Those bytes were written by an older build of the caller's own program; the user did not cause it, cannot fix it without knowing the cache exists, and everything cached is re-derivable by definition. The stale entry is overwritten on the way out.
  - **`CacheError` is surfaced, not swallowed.** A cache is additive and a caller may reasonably want to push through a broken one, but that is the caller's decision to make with `Effect.catchTag("CacheError", …)`. A database that cannot be read is real and reportable, so it is not hidden here.

  ### `Uint8ArrayFromUtf8` — the missing UTF-8 codec
  Core's Schema ships `Uint8ArrayFromBase64`, `Uint8ArrayFromBase64Url` and `Uint8ArrayFromHex`, and nothing for UTF-8. So this package's own advice — cache values are bytes, encode them deliberately through a schema — could not be followed to the end: `Schema.fromJsonString(schema)` reaches `string` and stops. Consumers hand-wired a `TextEncoder` at exactly the seam the advice exists to close, or paid base64's 33% size premium to stay inside Schema.

  `Uint8ArrayFromUtf8` closes it. Encoding fails on malformed UTF-8 rather than substituting replacement characters, so a corrupt value stays distinguishable from a valid one containing `U+FFFD`.

### Documentation

- `Cache` and `App.layer` now document the `TestClock` ordering that decides whether cache expiry is testable at all: provide `TestClock.layer()` **outside** the `Effect.provide` supplying the cache, never beneath it. Underneath, the test body has no `TestClock` in its context and `TestClock.adjust` dies as a defect, so nothing you try to expire ever expires. [#352][#352]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#352]: https://github.com/spencerbeggs/effected/pull/352

## 0.2.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.1.3

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.2

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effect/sql-sqlite-node | dependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 |  |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.1.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effect/sql-sqlite-node | dependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 |  |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.0

### Features

- Initial release: durable local state for Effect — two services over one SQLite primitive, running on Node's built-in `node:sqlite` with no native compile step. Both surface failures as tagged errors carrying the underlying `SqlError` structurally.
  ### Store — a migrated SqlClient
  `Store` is a schema-versioned, migrated `SqlClient` with a migration ledger you own: `up`, `down`, `rollback` and a `status` projection. Layer construction runs pending migrations and puts any failure on the layer's typed error channel.
  ```ts
  import { Store, type StoreMigration } from "@effected/store";
  import { Effect } from "effect";

  const migrations: ReadonlyArray<StoreMigration> = [
    {
      id: 1,
      name: "create-notes",
      up: (sql) => sql`CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)`,
      down: (sql) => sql`DROP TABLE notes`,
    },
  ];

  const StoreLive = Store.layerSqlite({ filename: "state.db", migrations });

  const program = Effect.gen(function* () {
    const store = yield* Store;
    const sql = store.client;
    yield* sql`INSERT INTO notes (body) VALUES (${"first"})`;
    return yield* sql<{ id: number; body: string }>`SELECT id, body FROM notes`;
  });

  Effect.runPromise(program.pipe(Effect.provide(StoreLive))).then(console.log);
  // [ { id: 1, body: "first" } ]
  ```
  ### Cache — TTL, tags and eviction
  `Cache` stores `key → Uint8Array` with an optional TTL, tags for bulk invalidation, a `maxEntries` eviction policy, a transactional `onRemoved` callback and a `PubSub` of lifecycle events. Expiry is lazy and clock-driven, so `TestClock` drives it deterministically.
  ```ts
  import { Cache } from "@effected/store";
  import { Duration, Effect } from "effect";

  const CacheLive = Cache.layerSqlite({ filename: "cache.db", maxEntries: 1000 });

  const program = Effect.gen(function* () {
    const cache = yield* Cache;
    yield* cache.set({
      key: "npm:effect",
      value: new TextEncoder().encode(`{"name":"effect"}`),
      tags: ["npm", "registry"],
      ttl: Duration.minutes(10),
    });
    const hit = yield* cache.get("npm:effect");
    return yield* cache.invalidateByTag("npm");
  });

  Effect.runPromise(program.pipe(Effect.provide(CacheLive))).then(console.log);
  // { count: 1, keys: [ "npm:effect" ] }
  ```
  Both services expose the same `layer` / `layerSqlite` / `layerTest` trio — driver-agnostic, batteries-included and in-memory — and fail through `StoreError`, `StoreMigrationError` and `CacheError`. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
