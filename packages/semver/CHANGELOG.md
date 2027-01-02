# @effected/semver

## 0.27.2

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

## 0.27.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.27.0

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

## 0.26.0

### Breaking Changes

#### Span names carry the `effected.semver` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.semver.Module.operation`: `Comparator.parse` is now `effected.semver.Comparator.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.semver.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.25.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.24.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.23.0

### Features

#### node-semver's view of a range

- A `Range` is normalised for the range algebra: each comparator set is sorted, and it keeps the `>=0.0.0` floor that `*` desugars to. node-semver does neither, so a tool that reproduces it, such as one that rewrites dependency ranges the way a release tool does, could not read node-semver's answers off a `Range`. Two additions give them directly, and the normalised surface is unchanged.

- `Range.writtenSetsResult(input, options?)` returns the comparator sets as node-semver's `Range#set` holds them. `Range.writtenSets` is the `Effect` form, with a `Range.writtenSets` span. Both fail `InvalidRangeError`.

  - Each set's comparators are kept in the order they were written, and a duplicate keeps its first position.
  - The any-version floor, `>=0.0.0` (or `>=0.0.0-0` with `includePrerelease`), is dropped, so an any-version set is empty.
  - A set holding `<0.0.0-0` is just that comparator. Beside another set, a set that admits nothing is dropped, and an any-version set stands for the whole range.

- `range.isAny()` is node-semver's `new Range(input).range === ""`: `*`, `x`, `""`, `>=0.0.0` and `^1.0.0 || *` are any-version ranges, and `* <2.0.0` is not. It does not mean a prerelease satisfies the range: `*` still rejects `1.0.0-beta` under the default rule.

- Under `includePrerelease`, `Range.writtenSetsResult` writes a full hyphen upper bound such as `1.2.3 - 2.3.4` as `<=2.3.4`, as Effect core's `SemVerRange` expands it, where node-semver writes `<2.3.5-0`. No version lies between the two, so both match the same versions.

#### An empty `||` part matches every version

- `Range.parse` and `Range.FromString` now accept an empty part beside `||` (`||*`, `^1.0.0 ||`, `1.0.0 || || 2.0.0`, a bare `||`), and read it as `*`, as node-semver does. These inputs failed `InvalidRangeError` before. Effect core's `SemVerRange` still rejects them: with build metadata in a range, they are the inputs the kit accepts and core refuses. [#1318][#1318]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.22.0

### Features

- `VersionSpecifier` (#1210) parses a dependency specifier that is one operator and one complete version (`1.2.3`, `^1.2.3`, `~1.2.3`, `>=1.2.3`). It keeps the operator as written and rejects compound ranges, partial versions, wildcards and padded input with `InvalidVersionSpecifierError`, so a caller can rewrite the version without dropping part of a range. `VersionSpecifier.parse`, `parseResult` and the `FromString` codec are available. [#1239][#1239]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.21.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.20.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.19.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.18.0

### Breaking Changes

#### Comparison statics removed

- The dual statics `SemVer.compare`, `SemVer.equal`, `SemVer.gt`, `SemVer.gte`, `SemVer.lt`, `SemVer.lte`, `SemVer.neq` and `Range.filter` are gone. Each one repeated an instance method, so the kit now has a single way to spell each comparison. Statics with no instance counterpart, such as `Range.satisfies`, stay dual. Closes #269.

- **Migration:** call the instance method. For a data-last comparison in a pipeline, build one from `SemVer.Order` with core's `Order`: [#1098][#1098]

```ts
import { SemVer } from "@effected/semver";
import { Array as Arr, Order } from "effect";

// Before: SemVer.gt(a, b), Range.filter(versions, range)
a.gt(b);
range.filter(versions);

// Before: Arr.filter(versions, SemVer.gt(floor))
Arr.filter(versions, Order.isGreaterThan(SemVer.Order)(floor));
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.17.0

### Breaking Changes

#### `SemVerBump.prerelease()` increments the right-most numeric identifier

- `1.0.0-1.beta` now bumps to `1.0.0-2.beta` (previously `1.0.0-1.beta.0`). A `.0` is appended only when no identifier is numeric.

#### `Range` carries `includePrerelease`

- The `Range` schema gains `includePrerelease: boolean`, defaulting to `false` in the constructor and when decoding. `Schema.encode(Range)` output now includes the key, and `Equal`/`Hash` take it into account. `Range.FromString` cannot round-trip the flag.

### Features

- New `RangeOptions { includePrerelease?: boolean }`, accepted by `Range.parse(input, options?)`, `Range.parseResult(input, options?)` and `VersionCacheShape.resolveString(input, options?)`.
- With `includePrerelease: true`, partial and wildcard floors desugar to `-0` (`^1.2` becomes `>=1.2.0-0 <2.0.0-0`; `*` becomes `>=0.0.0-0`), and `test`, `filter`, `satisfies`, `maxSatisfying`, `minSatisfying` and version-cache lookups drop the same-tuple prerelease rule. Default behaviour is unchanged.
- `Range.union`, `intersect` and `simplify` propagate `self.includePrerelease`; `Range.isSubset(sub, sup)` is `false` when `sub` includes prereleases and `sup` does not. [#1091][#1091]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.16.0

### Breaking Changes

- Range edges now follow node-semver and Effect core. Most of these changes keep the same types but alter what a range matches, so review any stored constraint that uses a wildcard, an operator with a space after it, or build metadata.

#### Wildcard caret, tilde and comparison ranges

- `^*`, `~*`, `^x` and `~x.x` now match every release. They used to mean `>=0.0.0 <1.0.0-0` and reject `1.0.0`, so a constraint written this way now admits 1.x and later. `@effected/runtimes` resolves such a constraint to the latest version instead of stopping below `1.0.0`.
- `>*` and `<*` (and `>x`, `<x.x`) now match nothing. They used to match every release. `Range.intersect` with such a range fails with `UnsatisfiableConstraintError`, `isSubset(>*, anything)` is true, and `Range.simplify` drops the empty set when another set remains.
- A hyphen range with a `*` side drops that side's comparator, so `* - 2` is now `<3.0.0-0`. `Range.toString` output changes for these ranges.
- A wildcard beside other comparators in the same set contributes no bound, so `* <=0.0.0-1` and `^* >=0.0.0-0` now match `0.0.0-0`. A bare `*` is still `>=0.0.0` and still rejects prereleases. `Range.toString` drops the wildcard from such a set.
- `<1.x` and `<1.2.x` now desugar to `<1.0.0-0` and `<1.2.0-0`, so `>=1.0.0-alpha <1.x` no longer matches `1.0.0-beta`.

#### Parsing

- Any whitespace now separates comparators, `||` and hyphen ranges, and whitespace may follow an operator in both `Range` and `Comparator` (`>= 18`, `^ 1.2.3`). Constraints that used to fail to parse now parse. As a result, `@effected/workspaces` `PeerCheck` and `@effected/lockfiles` `LockfileIntegrity` now judge rows they used to skip, `@effected/npm` `DependencySpecifier` classifies `>= x` as a range, and `@effected/package-json` accepts more ranges.
- A concrete component after a wildcard (`1.*.3`, `x.1.2`, `*.1`) now fails with `InvalidRangeError`, which carries the position. It used to be accepted.
- Build metadata is dropped when `Range` and `Comparator` parse, and `formatComparator` never prints it, so `Comparator.FromString` no longer round-trips build metadata.

#### Prerelease bumps

- `SemVerBump.prerelease(id)` reads an all-digit identifier as a number: `1.2.3-1.0` bumped with `1` gives `1.2.3-1.1` (it used to throw), and `1.2.3` bumped with `1` gives `1.2.4-1.0`. A malformed identifier (empty, `a.b`, `01`, or an unsafe integer) throws an `Error` that names it.

#### Migration

- Search stored constraints for `^*`, `~*`, `>*` and `<*` and rewrite any whose new meaning you do not want. Replace a range that puts a concrete component after a wildcard with the equivalent range written without it.

### Bug Fixes

- `Range.simplify` keeps every distinct set when some sets are subsets of each other. `^1 || ^1 || ^2` used to simplify to `>=2.0.0 <3.0.0-0` and lose `^1`; it now keeps both. [#1066][#1066]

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

## 0.10.1

### Bug Fixes

- JSON Schemas derived from this package's schemas carry their string `pattern` again. Effect's JSON Schema export emits a `Schema.isPattern` check as `pattern` only when its regular expression has the `u` flag, and without it the pattern was dropped silently, leaving a bare `{ "type": "string" }`. Decoding was never affected. Every pattern in the package now has the `u` flag, which does not change what it accepts. [#866][#866]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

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

## 0.7.1

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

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

## 0.5.1

### Bug Fixes

- `SemVer.bump.major()` / `minor()` / `patch()` / `prerelease()` now throw an invariant error naming the component and `Number.MAX_SAFE_INTEGER` when a bump cannot be represented, instead of a raw schema-validation defect.

### Documentation

- `SemVerBump` documents that `bump` is an instance getter and that a MAJOR, MINOR or PATCH bump over a prerelease increments past it (`2.0.0-beta.1` → `3.0.0`), diverging deliberately from node-semver. [#614][#614]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#614]: https://github.com/spencerbeggs/effected/pull/614

## 0.5.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `SemVer`, `Range`, and `Comparator`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.2

### Documentation

- The dual matching statics on `Range` — `satisfies`, `filter`, `maxSatisfying`, `minSatisfying` — now state their data-first argument order explicitly: the subject comes first, the range second. "Dual API" alone did not say which order the data-first form takes, and the order is not recoverable from the call site when the two parameters are distinct classes.
- `Range.satisfies` additionally documents the failure a flipped call produces. TypeScript rejects it outright, so it only reaches callers without type checking — including untyped runtime probes — where it dispatches data-first and dies with `TypeError: range.test is not a function`, a message naming the parameter that received the version and so reading as a defect inside the package rather than a caller error. [#268][#268]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#268]: https://github.com/spencerbeggs/effected/pull/268

## 0.3.1

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.0

### Features

- ### Exact-version string schemas
  Two new `Schema.String`-typed refinements for consumer structs whose field must stay a plain string while still refusing anything that is not exactly one version:
  - `SemVer.ExactVersionString` — a valid SemVer 2.0.0 version, exactly as given (build metadata allowed).
  - `SemVer.PinnableVersionString` — the same, but rejects build metadata too: the notion a `<name>@<version>[+<integrity>]` pin grammar needs, since the first `+` after the version always begins the integrity component.

  Both stay typed as `string`; decode through `SemVer.FromString` instead when the parsed components are wanted.
  ### Validity predicates
  - `SemVer.isValid(input)` — `true` when `input` is a valid version string with **no** surrounding whitespace. `SemVer.parse`/`parseResult` continue to trim, matching node-semver's constructor; this predicate answers the stricter question "is this string, byte for byte, a version?"
  - `SemVer.isPinnable(input)` — `true` when `input` is valid by `isValid` **and** carries no build metadata.

  ````ts
  import { SemVer } from "@effected/semver";

  SemVer.isValid(" 1.2.3"); // false — parse() would trim and accept it
  SemVer.isPinnable("1.2.3+build"); // false — build metadata present
  ``` [#215](https://github.com/spencerbeggs/effected/pull/215) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

## 0.2.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.2.0

### Features

- ### `parseResult` on `SemVer`, `Range` and `Comparator`, plus `Range.intersectResult`
  The three `parse` statics ran a synchronous recursive-descent grammar behind an `Effect`, so the wrapper carried nothing but a tracing span and the error channel. A synchronous caller — a lint-staged handler, a non-Effect version checker — had to build a runtime to parse a version string. Each now has a sync twin returning `Result` directly:
  ```ts
  import { Range, SemVer } from "@effected/semver";
  import { Result } from "effect";

  const version = SemVer.parseResult("1.2.3"); // Result<SemVer, InvalidVersionError>
  const range = Range.parseResult("^1.0.0"); // Result<Range, InvalidRangeError>

  if (Result.isSuccess(version) && Result.isSuccess(range)) {
  	console.log(Range.satisfies(version.success, range.success)); // => true
  }
  ```
  `Comparator.parseResult` completes the set, returning `Result<Comparator, InvalidComparatorError>`.

  `Range.intersect` gets the same treatment as `Range.intersectResult`, a dual static returning `Result<Range, UnsatisfiableConstraintError>`. It is the only other surface in the package with this shape — a pure, total cross-product over comparator sets whose one failure mode, an empty intersection, is already a typed error. A version-solving loop calling it thousands of times per resolution is exactly the caller that should not be paying for a span, and leaving it as the one pure fallible boundary still reachable only through `Effect` would have made the package's own surface inconsistent on the axis this change exists to settle.

  This follows the kit's sync-primitive convention, matching `Jsonc.parseResult` and `Markdown.parseResult`. Every existing signature is unchanged. `SemVer.parse`, `Range.parse`, `Comparator.parse` and `Range.intersect` keep their exact types, error channels and named spans, and are now defined in terms of their `Result` twins via `Effect.fromResult`, so the two forms cannot drift — the `Result` variant is the single engine path and the `Effect` variant adds only the span.

  Nothing was added to the comparison statics. `SemVer.compare` and `Range.satisfies` already return `-1 | 0 | 1` and `boolean` as plain dual functions, so they are total, synchronous and correct as they stand; a `Result` twin there would be dead surface wrapping a value that cannot fail.

  Parity is asserted rather than assumed. Every case — full versions, prereleases, build metadata, caret, tilde, x-range, hyphen and union ranges, and the malformed inputs for each — is checked in both directions, along with both the data-first and data-last forms of `intersectResult`, so a future edit that re-derives the grammar on one side fails in this package's own suite rather than in a consumer. [#125][#125]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.1.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.0

### Features

- Strict SemVer 2.0.0 versions, ranges and comparators as Effect schemas. `SemVer`, `Comparator` and `Range` are `Schema.Class`es — a version is a validated value with methods on it, not a string you re-parse at every call site — and each carries a `FromString` codec you can embed in your own schemas. Parsing is strict (no `v` prefix, no leading zeros, no partial consumption) and every failure is a tagged error carrying the offending string and the position where the grammar gave up. Zero runtime dependencies, no IO.
  ### Versions
  Parse, bump, compare and truncate. Instance methods are canonical; cross-cutting operations are dual statics on the owning class.
  ```ts
  import { Range, SemVer } from "@effected/semver";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
    const version = yield* SemVer.parse("1.2.3");
    const next = version.bump.minor();
    const range = yield* Range.parse("^1.0.0");
    return [next.toString(), range.test(version), version.gt(next)] as const;
  });

  console.log(Effect.runSync(program));
  // => ["1.3.0", true, false]
  ```
  Equality follows the spec, not the string: `Equal.equals` ignores build metadata and includes prerelease identifiers, and `SemVer` overrides `[Hash.symbol]` to agree. Collection operations are statics — `sort`, `max`, `min`, `groupBy`, `latestByMajor`, `latestByMinor`.
  ### Ranges and comparators
  A `Range` is a union of comparator sets parsed from the node-semver dialect (hyphen ranges, X-ranges, tilde, caret, `||`). The algebra is `union`, `intersect`, `isSubset`, `equivalent` and `simplify`; intersecting disjoint ranges fails with `UnsatisfiableConstraintError` rather than quietly returning a range that matches nothing.
  ```ts
  import { Range, SemVer } from "@effected/semver";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
    const caret = yield* Range.parse("^1.0.0");
    const floor = yield* Range.parse(">=1.5.0");
    const both = yield* Range.intersect(caret, floor);
    const versions = [SemVer.of(1, 2, 0), SemVer.of(1, 6, 0), SemVer.of(2, 0, 0)];
    return [both.test(SemVer.of(1, 6, 0)), Range.filter(versions, caret).map((v) => v.toString())] as const;
  });

  console.log(Effect.runSync(program));
  // => [true, ["1.2.0", "1.6.0"]]
  ```
  ### Diffing and the version cache
  `VersionDiff.between(a, b)` classifies a change and carries the signed component deltas. `VersionCache` is a `Context.Service` over a sorted, deduplicated version set with range resolution and neighbor navigation, provided by `VersionCache.layer`.
  ```ts
  import { SemVer, VersionCache } from "@effected/semver";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
    const cache = yield* VersionCache;
    yield* cache.load([SemVer.of(1, 0, 0), SemVer.of(1, 4, 2), SemVer.of(2, 0, 0)]);
    const latest = yield* cache.latest();
    const resolved = yield* cache.resolveString("^1.0.0");
    return [latest.toString(), resolved.toString()] as const;
  }).pipe(Effect.provide(VersionCache.layer));

  console.log(Effect.runSync(program));
  // => ["2.0.0", "1.4.2"]
  ```
  Seven tagged errors — `InvalidVersionError`, `InvalidComparatorError`, `InvalidRangeError`, `UnsatisfiableConstraintError`, `EmptyCacheError`, `VersionNotFoundError`, `UnsatisfiedRangeError` — each carry the structured payload a caller needs to report what actually went wrong. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
