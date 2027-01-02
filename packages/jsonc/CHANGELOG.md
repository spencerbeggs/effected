# @effected/jsonc

## 0.28.2

### Bug Fixes

- `JsoncFormatter` with no `eol` formats with the document's own line ending, so a CRLF file stays CRLF
- A bare carriage return, U+2028 and U+2029 count as line breaks when formatting, so a line comment ended by one keeps the text after it outside the comment and the output parses
- `JsoncFormatter.format` and `formatToString` accept options in the `JsoncFormattingOptionsLike` shape, without constructing a `JsoncFormattingOptions`

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Other

- With no `eol`, a document that mixes line endings can need more than one formatting pass to settle [#1862][#1862]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.28.1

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

## 0.28.0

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

## 0.27.0

### Breaking Changes

#### Span names carry the `effected.jsonc` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.jsonc.Module.operation`: `Jsonc.parse` is now `effected.jsonc.Jsonc.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.jsonc.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.26.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.25.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.24.0

### Breaking Changes

- `JsoncModifier` now lays out the text it generates to match the document (#1208, #1209), so the bytes it produces change for callers who pass no `formattingOptions` and for every delete.

- An insert can return two edits on JSONC with a trailing comment (the last member's comma and the new member). `JsoncEdit.applyAll` handles them; code that takes `edits[0]` alone no longer sees the whole change.

- Inserted and replaced multi-line values are indented to their position, a CRLF document keeps its line endings, and the indent unit is inferred from the document when `formattingOptions` is absent.

- A delete takes its line with it and collapses an emptied container to `{}` or `[]`, unless a comment remains inside.

### Features

- `insertAfter` places a new member directly after a named sibling instead of last.
- `createParents` builds missing object ancestors instead of failing. It never overwrites a value of the wrong type, never invents an array, and stops at the parser's 256 nesting levels with a typed failure.

### Bug Fixes

- A trailing-comma case no longer writes the new member outside the enclosing object.
- A plain append keeps the last member's trailing comment with that member. [#1239][#1239]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.3.0 | 0.4.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.23.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.2.0 | 0.3.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.22.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Digest replaces Crypto

- `JsoncFingerprint.hash` and `JsoncFingerprint.hashText` now require `Digest.Digest` (from `effect/crypto`) instead of `Crypto`, and `hashText`'s error channel is `never`. `hashResult` and `hashTextResult` are unchanged. Provide `Digest.layerWebCrypto` or `NodeCrypto.layerDigest`. Hashes are byte-identical to before. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.1.1 | 0.2.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.21.0

### Features

- `JsoncCanonicalizeOptions` opts in, per value kind, to lenient fingerprinting: `bigint` as a bare decimal literal, `undefined` omitted (`null` in arrays), non-finite numbers as `null`, and `toJSON` on a `Date` only or on any object. `canonicalizeResult`, `canonicalize`, `hash` and `hashResult` take it as an optional last argument. The strict RFC 8785 default is unchanged (#1121).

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

## 0.20.1

### Bug Fixes

- The internal cause-message helper no longer throws when an error's `message` or `cause` getter (or a proxy trap) throws; that node is read as having no message. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.20.0

### Breaking Changes

#### `JsoncModifier.modify` fails typed on unserializable values

- The error channel of `JsoncModifier.modify` widens from `JsoncModificationError` to `JsoncModificationError | JsoncStringifyError`. Circular and `bigint` values, and a function or symbol at the root or at an existing key, used to die as defects and now fail with `JsoncStringifyError`, which carries no path.

- **Migration:** an exhaustive match over the modify error needs a `JsoncStringifyError` arm.

### Bug Fixes

- Inserting a function or symbol value used to report success while writing the invalid text `"key": undefined`. It now fails with `JsoncStringifyError` and leaves the text unchanged. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.19.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.18.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.17.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.15.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.15.1

### Bug Fixes

- `JsoncParseError.message` now renders each detail's position 1-based (`line + 1:character + 1`), so a CLI printing the message shows the line and column a person counts in their editor. The structured `JsoncParseErrorDetail` `line`/`character` fields are unchanged and remain 0-based per LSP convention. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.15.0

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

## 0.14.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.13.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.12.0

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

## 0.11.1

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.11.0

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

## 0.10.0

### Features

- `JsoncFingerprint.hashResult(value, digest)` and `JsoncFingerprint.hashTextResult(text, digest, options?)` are the synchronous twins of `hash` and `hashText`, for callers with no fiber to run an `Effect` in — a bundler plugin's synchronous hook, a cache `read`/`write` invoked from inside a host callback. Each agrees byte for byte with its `Effect` counterpart. Closes effected#531.
- The new `JsoncDigest` type (`(bytes: Uint8Array) => Uint8Array`) is the caller's own SHA-256 implementation, taken as an argument the way `@effected/tsconfig-json`'s `TsconfigLoaderSyncOptions` takes its file and path operations: the package still imports nothing from `node:*` and assumes no runtime, and a Node consumer passes a one-line `createHash("sha256")` wrapper.
- They are named `*Result`, not `*Sync`, per the kit's sync primitive policy — what differs from the `Effect` form is the return type.
- `JsoncCanonicalizeError` gains an `InvalidDigest` code, raised at path `""` when a supplied digest throws or returns anything other than 32 bytes. A wrong-algorithm binding therefore fails typed — never as an escaping exception through the `Result` contract, which would crash the synchronous host these twins exist to serve, and never as a plausible-looking digest of the wrong width. The 64-lowercase-hex output guarantee is unchanged.
- No change to `hash`, `hashText`, `canonicalize`, `canonicalizeResult` or `normalizeEol`; the additions are purely additive. [#683][#683]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#683]: https://github.com/spencerbeggs/effected/pull/683

## 0.9.0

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

## 0.8.1

### Performance

- Reduced string-token scan cost for escape-heavy JSONC by accumulating decoded segments and joining once, instead of repeatedly concatenating in the scanner loop.

- Output, public API, and JSONC compatibility behavior are unchanged; this only changes how token text is assembled internally. [#560][#560]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#560]: https://github.com/spencerbeggs/effected/pull/560

## 0.8.0

### Features

- Adds the `JsoncFingerprint` module: canonical JSON serialization (RFC 8785, the JSON Canonicalization Scheme) and SHA-256 content fingerprints over it.

- `canonicalizeResult` (sync `Result`) and `canonicalize` (`Effect`) serialize a JSON value to compact, key-sorted canonical text, failing typed with `JsoncCanonicalizeError` on any value that isn't representable — deliberately stricter than `Jsonc.stringify`'s drop/null semantics, since a fingerprint of a silently altered document would be a lie:

```ts
import { JsoncFingerprint } from "@effected/jsonc";
import { Result } from "effect";

const ok = JsoncFingerprint.canonicalizeResult({ b: 2, a: 1 });
if (Result.isSuccess(ok)) {
	console.log(ok.success); // => '{"a":1,"b":2}'
}
```

- `hash` and `hashText` compute the content fingerprint — a 64-character lowercase-hex SHA-256 digest with no algorithm prefix — of a JSON value or of raw text, via core's `Crypto.Crypto` service:

```ts
import { JsoncFingerprint } from "@effected/jsonc";
import { Effect } from "effect";

const program = Effect.gen(function* () {
	// Key order never matters: both values fingerprint identically.
	const a = yield* JsoncFingerprint.hash({ b: 2, a: 1 });
	const b = yield* JsoncFingerprint.hash({ a: 1, b: 2 });
	return a === b; // true
});
// Provide a Crypto layer at the edge, e.g. NodeCrypto.layer from "@effect/platform-node".
```

- `hashText` accepts a `normalizeEol` option to make file-content hashes stable across checkout line-ending settings; `JsoncFingerprint.normalizeEol` exposes the same normalization as a standalone pure function. [#517][#517]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#517]: https://github.com/spencerbeggs/effected/pull/517

## 0.7.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.6.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `Jsonc`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.5.2

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.5.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.5.0

### Features

- ### `parseTreeResult`: the sync `Result` twin of `parseTree`
  `Jsonc.parseTree` ran a synchronous parser behind an `Effect`, so the wrapper carried nothing but a tracing span and the error channel. A synchronous caller wanting the AST — a config editor in a lint hook, a non-Effect build script — had to build a runtime and write `Effect.runSync(Effect.result(Jsonc.parseTree(text)))` to get at it. It now has a sync twin returning `Result` directly:
  ```ts
  import { Jsonc } from "@effected/jsonc";
  import { Option, Result } from "effect";

  const tree = Jsonc.parseTreeResult('{ "port": 3000 // dev\n }');
  if (Result.isSuccess(tree) && Option.isSome(tree.success)) {
  	console.log(tree.success.value.type); // => "object"
  }
  ```
  The return type is `Result<Option<JsoncNode>, JsoncParseError>` — `Option.none()` for empty input under `allowEmptyContent`, the aggregate `JsoncParseError` for malformed input, exactly as `parseTree` behaves.

  This completes the package's own symmetry under the kit's sync-primitive convention: `parseResult` and `stringifyResult` have had this shape since they were introduced, and `parseTree` was the one remaining parse entry point reachable only through `Effect`. The `parseTree` signature, error channel and named span are unchanged; it is now defined in terms of `parseTreeResult` via `Effect.fromResult`, so the `Result` variant is the single engine path and the two forms cannot drift. [#132][#132]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#132]: https://github.com/spencerbeggs/effected/pull/132

## 0.4.0

### Breaking Changes

- ### `JsoncEdit.applyAll` rejects overlapping edits
  `applyAll` now throws when two edits cover the same span, instead of
  applying them in reverse-offset order and silently producing corrupted
  text:
  ```ts
  import { JsoncEdit } from "@effected/jsonc";

  const edits = [
  	JsoncEdit.make({ offset: 0, length: 5, content: "hello" }),
  	JsoncEdit.make({ offset: 3, length: 2, content: "world" }),
  ];

  JsoncEdit.applyAll('{ "a": 1 }', edits);
  // throws: JsoncEdit.applyAll received overlapping edits at offsets 0 and 3
  // — overlapping edits are a programmer error
  ```
  Overlapping edits are a programmer error on a hand-constructed array, not
  hostile input, so the guard is a thrown defect rather than a typed failure —
  the package's hardening invariant still holds for everything that comes off
  the parser. `JsoncFormatter` and `JsoncModifier` never emit overlapping
  edits, so nothing that goes straight from a producer into `applyAll` is
  affected. This adopts toml's posture; all four format packages now agree.

### Features

- ### `Jsonc.stringify` / `Jsonc.stringifyResult`
  The facade gained the emission direction it was missing. With no options the
  output is byte-identical to `JSON.stringify(value, null, 2)`:
  ```ts
  import { Jsonc } from "@effected/jsonc";
  import { Result } from "effect";

  const ok = Jsonc.stringifyResult({ port: 3000, tags: ["a"] });
  if (Result.isSuccess(ok)) {
  	console.log(ok.success);
  	// {
  	//   "port": 3000,
  	//   "tags": [
  	//     "a"
  	//   ]
  	// }
  }
  ```
  `stringify` is the `Effect` form (carrying a `Jsonc.stringify` tracing span)
  and `stringifyResult` the synchronous `Result` form the first is defined in
  terms of — the same pairing as `parse`/`parseResult`. Failures carry a
  `JsoncStringifyError` whose `code` is a `JsoncStringifyErrorCode`:
  `CircularReference`, `BigIntValue` or `TopLevelUnrepresentable`, plus the
  engine's `detail` message and the offending `value`.
  ```ts
  const bad = Jsonc.stringifyResult(0n);
  if (Result.isFailure(bad)) {
  	console.log(bad.failure.code);
  	// "BigIntValue"
  }
  ```
  The typed channel is deliberately narrow. **Nested** unrepresentable values
  follow `JSON.stringify`'s documented semantics — `undefined`, functions and
  symbols are dropped from objects and become `null` in arrays — rather than
  erroring, because that is JSON's contract and matching it is the point. A
  throwing `toJSON` method or getter is caller code failing and rethrows as a
  defect.

  `JsoncStringifyOptions` carries `tabSize` and `insertSpaces`, the same
  vocabulary as `JsoncFormattingOptions`. A `tabSize` of `0` produces compact
  single-line output; `insertSpaces: false` indents with tabs:
  ```ts
  const compact = Jsonc.stringifyResult({ port: 3000 }, { tabSize: 0 });
  if (Result.isSuccess(compact)) {
  	console.log(compact.success);
  	// {"port":3000}
  }
  ```
  This is plain JSON emission, not JSONC. Comments live only in the
  document/edit layer (`JsoncNode`, `JsoncEdit`, `JsoncFormatter`), so no
  comment survives — or can be produced by — value-level stringification.

  `Jsonc.fromString` and `Jsonc.JsoncFromString` now ride this on their encode
  side, so a circular or `bigint` value fails as a schema issue during encode
  instead of throwing a defect out of the codec.
  ### `Jsonc.bind(target)`
  `bind` composes a target schema with the JSONC codec once and hands back a
  `JsoncBoundCodec` — the `schema` plus both directions pre-derived, so the use
  site needs no generic `Schema` machinery:
  ```ts
  import { Jsonc } from "@effected/jsonc";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ port: Schema.Number });
  const config = Jsonc.bind(Config);

  const program = Effect.gen(function* () {
  	const value = yield* config.decode('{ "port": 3000 // dev\n }');
  	// { port: 3000 }
  	const text = yield* config.encode(value);
  	// '{\n  "port": 3000\n}'
  	return [value, text] as const;
  });
  ```
  Both directions fail with `Schema.SchemaError`, exactly as
  `Schema.decodeEffect`/`Schema.encodeEffect` over `Jsonc.schema(target)`
  would; `bind` adds no error taxonomy of its own. The target's decoding and
  encoding service requirements flow through as `RD`/`RE`.

  Like `fromString` and `schema`, `bind` is schema-producing — each call
  composes a fresh schema and derives both directions from it. Bind the result
  to a `const`; that single binding is the whole point.

  `Jsonc.schema` also gained `RD`/`RE` service generics, bringing it to parity
  with the yaml and toml facades. [#122][#122]

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.3.0

### Features

- Added `Jsonc.parseResult(text, options?)` — a pure, synchronous
  `Result`-returning parse variant for callers that are not already inside an
  `Effect`. It runs the same error-recovery engine as `Jsonc.parse`: every
  parse error is collected and the failure side carries one aggregate
  `JsoncParseError`.
  ```ts
  import { Jsonc } from "@effected/jsonc";
  import { Result } from "effect";

  const ok = Jsonc.parseResult('{ "port": 3000 // dev\n }');
  if (Result.isSuccess(ok)) {
  	console.log(ok.success); // => { port: 3000 }
  }

  const bad = Jsonc.parseResult("{ bad }");
  if (Result.isFailure(bad)) {
  	console.log(bad.failure._tag); // => "JsoncParseError"
  }
  ```
  `Jsonc.parse` is now defined in terms of `Jsonc.parseResult` — behavior is
  unchanged, and the `Effect` variant still carries the `Jsonc.parse` tracing
  span. Reach for `parseResult` at synchronous boundaries (a plain config
  loader, a build script) instead of wrapping
  `Effect.runSync(Effect.result(Jsonc.parse(text)))`. [#112][#112]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#112]: https://github.com/spencerbeggs/effected/pull/112

## 0.2.0

### Features

- ### `JsoncFormattingOptionsLike` — plain literals accepted for `formattingOptions`
  `JsoncModifyOptions.formattingOptions` now accepts either a `JsoncFormattingOptions` instance or a structurally-matching plain literal, exported as `JsoncFormattingOptionsLike`:
  ```ts
  import { JsoncModifier } from "@effected/jsonc";

  yield* JsoncModifier.modify(text, ["a"], 2, {
  	formattingOptions: { insertSpaces: false, tabSize: 2 },
  });
  ```
  `JsoncFormattingOptions` remains the canonical decoded form; only the option fields are read from either shape.

### Documentation

- Value spans for edits now cover exactly the value, byte-exact — a fix carried over from `jsonc-effect` 0.3.x, where spans over-reached trailing content and could swallow whitespace or comments after a value ([jsonc-effect#62](https://github.com/spencerbeggs/jsonc-effect/issues/62)). Consumers migrating from `jsonc-effect` can drop any downstream AST-plus-`trimEnd` workarounds. [#91][#91]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#91]: https://github.com/spencerbeggs/effected/pull/91

## 0.1.0

### Features

- Zero-dependency JSONC parsing, editing and formatting expressed as Effect schemas and pure functions. JSONC is JSON with comments and trailing commas — the format behind `tsconfig.json` and VS Code settings — and this package treats the source text as the document: modifications are computed as byte-minimal edits against the original bytes, so a change to one key leaves every comment, blank line and indentation choice untouched. Parsing recovers from errors and aggregates every diagnostic into one `JsoncParseError` rather than throwing on the first. No IO, no services, no runtime dependency other than `effect`.
  ### Decode straight into a domain schema
  `Jsonc.schema` composes with your own `Schema` so a JSONC string decodes into a validated value in one step. Malformed input fails through the typed channel, never as a throw.
  ```ts
  import { Jsonc } from "@effected/jsonc";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ port: Schema.Number });
  const ConfigFromJsonc = Jsonc.schema(Config);

  const program = Effect.gen(function* () {
    return yield* Schema.decodeUnknownEffect(ConfigFromJsonc)(`{
      // dev server
      "port": 3000
    }`);
  });

  Effect.runPromise(program).then(console.log);
  // { port: 3000 }
  ```
  ### Editing without losing comments
  `JsoncModifier.modify` returns a `JsoncEdit` array — offset, length and replacement content — that `JsoncEdit.applyAll` splices into the original text. Only the bytes covered by an edit change.
  ```ts
  import { JsoncEdit, JsoncModifier } from "@effected/jsonc";
  import { Effect } from "effect";

  const source = `{
    // dev server
    "port": 3000
  }`;

  const program = Effect.gen(function* () {
    const edits = yield* JsoncModifier.modify(source, ["port"], 8080);
    return JsoncEdit.applyAll(source, edits);
  });

  Effect.runPromise(program).then(console.log);
  // {
  //   // dev server
  //   "port": 8080
  // }
  ```
  `Jsonc.parse` / `Jsonc.parseTree` recover to a plain value or an offset-preserving `JsoncNode` AST; `Jsonc.stripComments` yields valid JSON offset-preservingly; `JsoncFormatter` computes whitespace-normalizing edits; and `JsoncVisitor` walks a document as a `Stream` with `Stream.take` early termination. Hostile input (deep nesting, unterminated literals) fails through the error channel, never as a stack overflow. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
