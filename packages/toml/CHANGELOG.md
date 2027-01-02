# @effected/toml

## 0.26.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- The parser and formatter use `ByteOrderMark` and `LineEnding` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.26.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.26.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.25.0

### Features

- `TomlParseError`, `TomlStringifyError`, `TomlModificationError` and `TomlDiagnostic` have a `describe` method. `error.describe({ content: false })` gives the code and position without quoting the file, so a failure in a file you did not choose can be reported safely [#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.24.0

### Breaking Changes

#### Span names carry the `effected.toml` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.toml.Module.operation`: `Toml.parse` is now `effected.toml.Toml.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.toml.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.23.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.22.0

### Breaking Changes

- Parsing now refuses a raw lone surrogate in a document and fails with the new `LoneSurrogate` code, which `TomlLexErrorCode` gains. A document that parsed before with a lone surrogate now fails, and an exhaustive `switch` over `TomlLexErrorCode` must handle the new code.

### Features

- `TomlInsertTableOptions.comments` accepts `"next"` or `"anchor"` to choose where comments attach when a table is inserted

## 0.21.0

### Breaking Changes

#### A lone surrogate fails every write

- A string or key that holds an unpaired UTF-16 surrogate now fails to write with the new diagnostic code `LoneSurrogate`. Before, it was written raw, and a UTF-8 encoder turned it into U+FFFD, so the file no longer read back as the value. TOML text is UTF-8, which has no encoding for a lone surrogate, and a `\uD800` escape is invalid TOML. A well-formed surrogate pair is written as before.

- Every write path refuses: `Toml.stringify` and `Toml.stringifyResult` (a `TomlStringifyError`), the encode side of `TomlFromString`, `Toml.schema()` and `Toml.bind()` (a `Schema.SchemaError`), and `TomlFormat.modify` and `TomlFormat.insertTable` (a `TomlModificationError`). The diagnostic names the path of the string or key. `LoneSurrogate` joins `TomlStringifyErrorCode` and `TomlErrorCode`.

- Migration:

- An exhaustive `switch` or `Match` over `TomlStringifyErrorCode` or `TomlErrorCode` must handle `LoneSurrogate`.

- Code that writes untrusted strings (user input, text decoded from UTF-16 or sliced at a code-unit offset) should remove or replace lone surrogates first, or handle the failure.

```ts
import { Toml } from "@effected/toml";
import { Effect } from "effect";

const program = Toml.stringify({ name: "ok\uD800" }).pipe(
  Effect.catchTag("TomlStringifyError", (error) =>
    error.diagnostic.code === "LoneSurrogate" ? Toml.stringify({ name: "ok" }) : Effect.fail(error),
  ),
);
```

- Parse still accepts a raw lone surrogate in the source text, so a value parsed from such text cannot be written back.

### Features

#### Insert a new table without reformatting the file

- `TomlFormat.insertTable(text, path, entries, options?)` computes one zero-length edit that adds a `[path]` table holding `entries`, keeping every existing byte, comments included. `insertTableToString` applies it. `insertTableResult` and `insertTableToStringResult` are the synchronous `Result` forms. `entries` render like `Toml.stringify` renders them: nested plain objects become `[path.sub]` sections, and arrays of plain objects become `[[path.sub]]` sections. Missing parents are fine.

- The table goes after the last section of the deepest existing group it belongs to, so `[server.tls]` lands after `[server]` and the tables beneath it. Under an array of tables it joins the last element. With no group to join it goes at the end of the document. It lands after the comment lines attached to the end of that section, while a comment block that runs straight into the next header stays with that header. One blank line separates it on each side. `TomlInsertTableOptions` takes `after`, a table to follow in place of that rule, and `newline`.

- A refusal fails `TomlModificationError` with a diagnostic code: `TableRedefined` when the table exists, `ArrayOfTablesConflict`, `DuplicateKey` when a key of that name holds a value, `DottedKeyConflict`, `InlineTableExtended` when a parent is an inline table, `NestingDepthExceeded`, or a stringify code. The output is reparsed before it is returned.

```ts
import { TomlFormat } from "@effected/toml";
import { Effect } from "effect";

const text = "[server]\nport = 1\n# dev only\n\n[client]\n";
const program = Effect.gen(function* () {
  return yield* TomlFormat.insertTableToString(text, ["server", "tls"], { cert: "a.pem" });
  // '[server]\nport = 1\n# dev only\n\n[server.tls]\ncert = "a.pem"\n\n[client]\n'
});
```

### Bug Fixes

- `Toml.stringify`, `TomlFormat.modify` and `TomlFormat.insertTable` write U+FFFD in a string or key as the `\uFFFD` escape. Written raw, it made the output fail to parse, because the parser refuses a raw U+FFFD as the mark of a lossy UTF-8 decode.

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.19.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.3.0 | 0.4.0 |

## 0.19.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.2.0 | 0.3.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.18.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.1.1 | 0.2.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.17.0

### Bug Fixes

- Diagnostic positions come from `@effected/source`, fixing a character of `-1` at the `\n` of a `\r\n`. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.0.0 | 0.1.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.16.0

### Features

- Adds the synchronous twins `TomlFormat.modifyResult` and `modifyToStringResult`, `TomlDocument.parseResult` and `TomlDocument#toValueResult`. Each returns a `Result`, and the Effect forms are built from them.
- Every parse path (`Toml`, `TomlDocument` and `TomlVisitor`) maps engine errors the same way.

### Bug Fixes

- `TomlDocument#toValue` and `TomlVisitor.visit` do their work when the effect or stream runs, not when the method is called, so an engine defect dies inside the effect instead of throwing.

### Other

- Tracing: `TomlFormat.modify` no longer opens a nested `TomlDocument.parse` child span, and `modifyToString` no longer opens a nested `modify` span. [#1066][#1066]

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

## 0.11.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.11.1

### Bug Fixes

- `TomlParseError.message` now renders the first diagnostic's position 1-based (`line + 1:character + 1`), so a CLI printing the message shows the line and column a person counts in their editor. The structured `TomlDiagnostic` `line`/`character` fields are unchanged and remain 0-based per LSP convention. [#937][#937]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#937]: https://github.com/spencerbeggs/effected/pull/937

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
- Updated `Toml` and `TomlDocument`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.2

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.3.0

### Features

- ### `Toml.parseResult` and `Toml.stringifyResult`: the synchronous `Result` primitives
  TOML parsing and stringification are pure synchronous computation, so the `Effect` wrapper on `Toml.parse` and `Toml.stringify` carried nothing but a tracing span and the error channel. Synchronous callers — a lint-staged handler, a non-Effect config loader — had to build a runtime and write `Effect.runSync(Effect.result(...))` to reach an engine that never suspends.

  Both entry points now have a sync twin returning `Result` directly:
  ```ts
  import { Toml } from "@effected/toml";
  import { Result } from "effect";

  const parsed = Toml.parseResult('name = "Alice"');
  if (Result.isSuccess(parsed)) {
  	console.log(parsed.success); // => { name: "Alice" }
  }

  const text = Toml.stringifyResult({ name: "Alice" });
  ```
  `parseResult` returns `Result<unknown, TomlParseError>` and `stringifyResult` returns `Result<string, TomlStringifyError>`, with the same `TomlStringifyOptions` parameter — the same values, the same typed errors and the same diagnostics the `Effect` forms already produced.

  This follows the kit's sync-primitive convention, matching `Jsonc.parseResult` / `Jsonc.stringifyResult` and `Markdown.parseResult` / `Markdown.stringifyResult`. `Toml.parse` and `Toml.stringify` are unchanged in signature, error channel and span, and are now defined as `Effect.fromResult(Toml.parseResult(...))` and `Effect.fromResult(Toml.stringifyResult(...))` behind those same spans, so the two forms cannot drift: the `Result` variant is the single engine path, and the `Effect` variant adds only the span. The `TomlFromString` codec's encode direction routes through `stringifyResult` for the same reason.

  The defect firewall is unchanged and now pinned on both paths. The engine's raw carriers (`RawTomlError`, `GuardExceeded`) still materialize into `TomlParseError` / `TomlStringifyError` — including a `NestingDepthExceeded` diagnostic for a depth bomb — while any other throw is a genuine defect and still escapes: as a `Die` through the `Effect` forms, and as a real synchronous throw to a `Result` caller, which is the correct shape for a defect at a synchronous boundary.

  Parity is asserted directly rather than assumed. Every representative document, error case and depth bomb is checked in both directions, so a future edit that re-derives the engine on one side fails in this package's own suite rather than in a consumer. [#125][#125]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.2.0

### Breaking Changes

- ### `TrailingCommaInInlineTable` and `NewlineInInlineTable` error codes removed
  Both codes left `TomlParseErrorCode` and the aggregate `TomlErrorCode`. The
  constructs they rejected — a trailing comma before `}` and a newline inside
  `{ ... }` — are legal in TOML 1.1.0, so nothing produces either code any
  more. They are gone from the public union rather than kept as unreachable
  members, so a `switch` over `TomlParseErrorCode` that still names them no
  longer typechecks:
  ```ts
  // Before — both arms reachable under the 1.0 parser
  switch (diagnostic.code) {
  	case "TrailingCommaInInlineTable":
  	case "NewlineInInlineTable":
  		return "malformed inline table";
  }

  // After — delete both arms; the input they flagged now parses
  ```
  This is a pre-`0.1.0` change; nothing built on the old union has been
  published.

### Features

- ### TOML 1.1.0 parsing, in place
  `Toml.parse` accepts the full TOML 1.1.0 grammar (the spec released
  2025-12-24) unconditionally. There is no spec-version option and no opt-in:
  1\.0 documents are a subset of what the parser already took, so existing input
  keeps parsing to the same values.

  Four grammar additions come with it:
  ```toml
  esc = "\e[1m"              # \e — the escape character, U+001B
  byte = "\xF6"              # \xHH — a two-hex-digit escape over U+0000-U+00FF

  table = {
  	# newlines, comments and a trailing comma are all legal inside { }
  	name = "Alice",
  	age = 30,
  }

  start = 07:32               # seconds are optional and materialize as 0
  stamp = 1979-05-27T07:32Z
  ```
  Seconds are optional in both times and date-times, and a missing seconds
  field decodes as second `0`. The fractional part nests inside the seconds
  group in the grammar, so dropping seconds while keeping a fraction stays an
  error:
  ```ts
  const bad = Toml.parse("t = 07:32.5");
  // fails with TomlParseError — a secfrac requires its seconds
  ```
  Writes stay conservative. `Toml.stringify` keeps emitting 1.0 spellings —
  always explicit seconds, single-line inline tables, and `\u001B` rather
  than `\e` for the escape character — all of which are valid 1.1.0, so
  output remains readable by 1.0-only consumers.

  The conformance corpus moved with the parser: the vendored toml-test fixtures
  are now the upstream `files-toml-1.1.0` subset, 214 valid and 467 invalid
  files, passing at 100% with no skip list.
  ### `Toml.bind` for pre-bound domain codecs
  `Toml.bind(target)` composes a target schema with the TOML codec once and
  returns a `TomlBoundCodec` — the composed `schema` plus `decode` and `encode`
  derived from it — so call sites need no generic `Schema` machinery:
  ```ts
  import { Toml } from "@effected/toml";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ name: Schema.String });
  const config = Toml.bind(Config);

  const program = Effect.gen(function* () {
  	const value = yield* config.decode('name = "Alice"');
  	// { name: "Alice" }
  	return yield* config.encode(value);
  	// 'name = "Alice"\n'
  });
  ```
  Both directions fail with `Schema.SchemaError`, exactly as
  `Schema.decodeEffect` / `Schema.encodeEffect` over `Toml.schema(target)`
  would, and the target's decoding and encoding service requirements flow
  through. `bind` is schema-producing — each call composes a fresh schema and
  derives both directions from it — so bind the result to a `const` and reuse
  it; that single binding is the point. [#122][#122]

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.0

### Features

- Zero-dependency TOML 1.0.0 parsing, editing and formatting expressed as Effect schemas and pure functions. The engine is written from scratch against the TOML 1.0.0 spec — the only format package in the repo that vendors no upstream code — and parses into a lossless linear CST whose expression spans tile the source byte-exact, so `TomlDocument.parse(text).stringify()` reproduces the original text exactly for any valid document. `effect` is the only runtime dependency.
  ### Decode straight into a domain schema
  `Toml.schema` composes with your own `Schema`; `Toml.stringify` emits canonical TOML.
  ```ts
  import { Toml } from "@effected/toml";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ name: Schema.String, port: Schema.Number });
  const ConfigFromToml = Toml.schema(Config);

  const program = Effect.gen(function* () {
    return yield* Schema.decodeUnknownEffect(ConfigFromToml)(`
      name = "api"
      port = 3000
    `);
  });

  Effect.runPromise(program).then(console.log);
  // { name: "api", port: 3000 }
  ```
  ### Editing without losing comments
  `TomlFormat.modify` computes a `TomlEdit` array against the parsed CST; `modifyToString` applies it in one step. Comments, blank lines and layout an edit does not cover come through byte-identical.
  ```ts
  import { TomlFormat } from "@effected/toml";
  import { Effect } from "effect";

  const source = `# server config
  name = "api"
  port = 3000 # dev default
  `;

  Effect.runPromise(TomlFormat.modifyToString(source, ["port"], 8080)).then(console.log);
  // # server config
  // name = "api"
  // port = 8080 # dev default
  ```
  ### An honest value model
  Integers past ±(2^53 − 1) decode to `bigint` instead of silently losing precision, and TOML's four date-time types decode to calendar-validated `Schema.Class` value objects — `TomlLocalDate`, `TomlLocalTime`, `TomlLocalDateTime`, `TomlOffsetDateTime` — instead of a `Date` that cannot represent a local time. TOML has no null, so `Toml.stringify` on a value containing `null` fails with a structured `UnsupportedValue` diagnostic naming the offending path rather than dropping the key. Every fallible entry point carries a typed error built from `TomlDiagnostic`, with nesting-depth guards so hostile input fails through that channel rather than as a stack overflow. `TomlVisitor` walks a document as a `Stream` of visitor events. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
