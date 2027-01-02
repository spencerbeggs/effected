# @effected/yaml

## 0.36.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- `YamlFormat` keeps a byte order mark with `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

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

## 0.36.1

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

## 0.36.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

#### `LintContext` is now `YamlLintContext`

- The context type passed to a YAML lint rule has a new name. Its fields are unchanged. This affects code that writes its own `YamlRule` and names the context type.

- **Migration:** rename the type import. [#1836][#1836]

```typescript
import type { YamlLintContext } from "@effected/yaml";
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1836]: https://github.com/spencerbeggs/effected/pull/1836

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.35.0

### Breaking Changes

- Some documents YAML does not allow are now an error, where part of them was lost or misread before:
  - a second root node: an indented `a: 1` followed by `b: 2` in the first column answered only `{ b: 2 }`
  - a `?` or a `-` later on another entry's line, such as `a: ? b`
  - an anchor or tag before a `?` on the same line, or after the last entry of a mapping with nothing to attach to

### Bug Fixes

- A `?` key that holds a mapping or a sequence on its own line now parses as written: `- ? a`, `? a: b`, `? - a: 1` and `: ? b` gave a flattened or wrong structure
- A `?` entry with no value no longer becomes the value of an empty key above it: `a:` followed by `? b` answered `{ a: "b" }`
- An anchor or tag at the start of a key's line belongs to that key: `a:` followed by `&x b: 1` was refused
- A block scalar with an indentation digit on the document marker's line, such as `--- |2`, parses. `YamlFormat` can write this form, so its output did not always parse back [#1810][#1810]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.34.2

### Bug Fixes

- The `indentation` rule and style inference no longer read a leading byte order mark as one column of indentation
- Formatting or editing a document keeps the blank lines in and under a comment that stands between a key and its nested value. They were removed before [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.34.1

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.34.0

### Breaking Changes

#### A stricter parser for `a: ? b`

- `a: ? b` and similar explicit-key forms after a value on the same line are now parse errors; they were accepted before.

#### Anchors and tags ahead of a root block mapping attach by line

- A property ahead of a root block mapping's first key now belongs to the mapping when a line break separates it from the key, and to the key when it shares the key's line, whether or not a `---` marker precedes it. Valid YAML that failed with `UndefinedAlias` now parses, and the AST's `anchor` and `tag` placement for such documents moves. `&x` on its own line before `a: *x` is now an error, since the anchor belongs to the mapping.

#### `YamlLint.fix` withholds a fix that would change a value

- `YamlLint.fix` re-composes the result and leaves out any fix, from a custom rule too, that changes a value.

### Features

#### `YamlLint.fixReport`

- `YamlLint.fixReport(text, rules, config)` returns a `YamlLintFixReport`: the fixed `text`, the `applied` findings, and each `withheld` fix with its reason: `"overlap"`, `"value-change"` or `"unverified"`.

### Bug Fixes

- The `colon-spacing` fix no longer fuses an anchor or tag with the `:` after an empty key [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.33.0

### Breaking Changes

#### Span names carry the `effected.yaml` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.yaml.Module.operation`: `Yaml.parse` is now `effected.yaml.Yaml.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.yaml.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.32.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.31.0

### Features

#### Tag and anchor spans

- `YamlScalar`, `YamlMap` and `YamlSeq` gain optional `tagRange` and `anchorRange` fields (both `YamlRange`). They span the tag as written and the `&name` anchor, and are present on nodes read from source.

#### Scalar source text

- `YamlScalar.sourceText(text)` returns the scalar's text as written: quotes and a block scalar header are included, properties (tag and anchor) never are. Closes #1440.

### Bug Fixes

- An empty scalar that carries a tag or anchor (`a: !!null`, `- &x`, `c: !!str`) is now zero-length immediately after its last property token. Before, it sat at the start of the next line, or at offset 0 at the end of a block. Diagnostics and splices now land on the scalar's own line. The scalar's span changes, which is observable to anyone who relied on the old offset. Closes #1439.
- An empty tagged entry in the middle of a sequence (`- !!str` followed by `- b`) now resolves through its tag (to `""`), as a trailing one already did.
- A document whose root is a lone tagged or anchored empty node (`--- !!str`, `!!null`) now composes an empty scalar that keeps its tag and anchor, instead of `contents: null`.

## 0.30.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.4.0 | 0.5.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.29.0

### Breaking Changes

- `modify` with `indent` or `indentSequences` (#1219) no longer re-lays out the whole document on a scalar edit. It splices the one region, so the scalar's comment and quote style survive. Callers who relied on the re-layout should call `YamlFormat.format` for it. [#1239][#1239]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.3.0 | 0.4.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.28.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.2.0 | 0.3.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.27.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/source | dependency | updated | 0.1.1 | 0.2.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.26.0

### Bug Fixes

#### Line breaks

- A bare CR now breaks a line in the lexer and composer, so a bare-CR document parses like its LF twin. `YamlToken` positions and lint lines follow the LSP line-break rule (LF, CRLF, bare CR), and diagnostics no longer count LS or PS as line breaks.
- A CRLF inside a single-quoted scalar no longer leaves a `\r`, and a root block scalar with an indent indicator after `---` decodes as it does without the marker.
- Positions are computed through `@effected/source`, fixing a character of `-1` at the `\n` of a `\r\n`.

#### Lint fixes keep the value

- Lint fixes no longer change a document's value:

- `colon-spacing` and `hyphen-spacing` decline fixes that would restructure content or move it across a later column; the issue is still reported.

- `trailing-spaces`, `empty-lines` and `comments-spacing` no longer report inside composed scalars, so they cannot edit multi-line plain scalar content. [#1151][#1151]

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

## 0.25.1

### Refactoring

- Rebuilt instances are now created by spreading the original, so a field added later cannot be dropped silently. Behaviour is unchanged. [#1098][#1098]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.25.0

### Breaking Changes

#### Unrepresentable values fail instead of stringifying

- `Yaml.stringify`, `stringifyResult`, the schema encoders, `YamlDocument.stringify`/`stringifyResult` and `YamlFormat.modify` now fail with code `UnrepresentableValue` (`YamlStringifyError` or `YamlModificationError`) on a function or symbol, or on a synthetic `YamlScalar` holding anything other than null, boolean, number, bigint or string. They previously wrote `String(value)` as a quoted scalar.

- `YAML_STRINGIFY_ERROR_CODES`, `YAML_MODIFY_ERROR_CODES` and their code types gain `"UnrepresentableValue"`, so the `YamlErrorCode` union gains a member; exhaustive switches must add a case.

#### Other behaviour changes

- A synthetic `YamlScalar` with a bigint value renders bare (preferring `node.raw`) rather than quoted; `YamlFormat.modify` now matches `Yaml.stringify`.
- A cyclic hand-built AST fails with `CircularReference` on first re-entry, not `NestingDepthExceeded` after the depth cap.

### Bug Fixes

- Parsed hex and octal integers beyond `MAX_SAFE_INTEGER` keep their raw spelling on round-trip. [#1091][#1091]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.24.0

### Features

- Adds the synchronous twins `YamlFormat.modifyResult` and `modifyToStringResult`, `YamlDocument.parseResult` and `parseAllResult`, and `YamlDocument#stringifyResult`. Each returns a `Result`, and the Effect forms are built from them.

### Bug Fixes

- `YamlFormat.modify` counts a replacement value's depth from the target's path. A value that used to die with an untyped `StringifyDepthExceeded` one or more keys down now fails typed with `NestingDepthExceeded`.
- `YamlDocument#stringify` does its work when the effect runs, inside a new `YamlDocument.stringify` span, instead of when the method is called.

### Other

- Tracing: `modifyToString` no longer opens a nested `YamlFormat.modify` child span. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.23.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.22.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.21.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.19.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.19.1

### Bug Fixes

- `YamlParseError.message` now renders each diagnostic's position 1-based (`line + 1:character + 1`), so a CLI printing the message shows the line and column a person counts in their editor. The structured `YamlDiagnostic` `line`/`character` fields are unchanged and remain 0-based per LSP convention.
- `YamlStyleConflictError.message` renders each candidate's first-seen position 1-based the same way; the structured `StyleVoteTally` fields remain 0-based. [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.19.0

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

## 0.18.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.17.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.16.0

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

## 0.15.2

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.15.1

### Bug Fixes

- A leading byte-order mark no longer drops the first node of a document. The lexer counted the BOM as a column, so the first line lexed one column deeper than every line after it and the composer opened a second collection at that indent: `Yaml.parse("﻿a: 'x'\nb: 1\n")` returned `{ b: 1 }`, a BOM-prefixed sequence returned only its last item, and a BOM followed by a comment failed with `UnexpectedToken`. The BOM now occupies no column in the lexer and in the composer's column helpers (so a BOM-prefixed root mapping's terminal own-line comment survives too); node offsets stay indices into the original text, so `YamlFormat.modify` finds the first key and splices it in place. `YamlFormat.format` and the whole-document `modify` pipeline re-attach the source's leading BOM on re-emit instead of producing a delete-at-offset-0 edit; `YamlDocument.stringify` and `Yaml.stringify` still emit no BOM. Closes effected#694.
- A plain scalar rendered inside a flow collection is now quoted whenever it contains a flow indicator (`,`, `[`, `]`, `{`, `}`), per the flow-plain rules of YAML 1.2 §7.3.3. Previously `requiresQuoting` applied block-context rules everywhere, so `Yaml.stringify` with `defaultCollectionStyle: "flow"`, `YamlDocument.stringify` on a flow-styled node, and `YamlFormat.modify` into a flow collection could all emit `[p, q, y]` for the value `"p, q"` (three items on re-parse) or `{b: p}, c: y}` (unparseable). Block context is unchanged. The region-confined modify fast path renders and round-trip-probes under the target's own context, so it stays regional for flow parents. Closes effected#695. [#697][#697]
- `YamlFormat.modify` now takes a region-confined fast path when the target resolves to an existing single-line scalar: only that scalar's source span is spliced, preserving the original quote style, trailing same-line comments, and CRLF line endings everywhere else in the document. Previously every modify re-serialised the whole document, dropping the replaced node's comment and quote style and normalising line endings throughout. Closes effected#659.
- The whole-document pipeline remains the path for removals, insertions, `null` values, object values, block or multi-line scalars, tagged or anchored targets, and any explicit stringify option (`defaultScalarStyle`, `forceDefaultStyles`, `sortKeys`, `indent`, `indentSequences`, `finalNewline`); those results are byte-identical to prior behavior (line endings normalised to LF).
- An `Object.is` round-trip probe re-composes the spliced document before the edit is returned; any mismatch falls back to the whole-document pipeline, so the fast path can never change the resolved value. [#682][#682]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#682]: https://github.com/spencerbeggs/effected/pull/682

[#697]: https://github.com/spencerbeggs/effected/pull/697

## 0.15.0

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

## 0.14.0

### Bug Fixes

#### `YamlFormat.modify` recursively lowers object and array values

- `modify` used to lower only scalar-compatible values into AST nodes; a mapping or sequence value fell through to the node stringifier's `String(value)` fallback and silently corrupted the document with the literal text `[object Object]`. `modify` now lowers a whole object graph the same way `Yaml.stringify` does — an array becomes a block sequence and any other non-null object a block mapping over its own enumerable string keys — so the two agree on what a given JavaScript value means (#642).

- A replacement value with no finite rendering fails typed instead of hanging or overflowing the stack: a circular reference raises `YamlModifyErrorCode.CircularReference`, and a graph nested more than 256 levels deep raises `NestingDepthExceeded`. `YamlModifyErrorCode` gains these two members.

#### Block-collection spans no longer swallow a disowned trailing comment

- A block map or sequence's reported `offset`/`length` used to run past a floating comment at a shallower indent that the comment model had already reattributed to an enclosing scope — so a caller splicing text at the end of the collection (via `findAtOffset` or similar) inserted after that comment instead of before it. The span now stops where the comment model says the collection actually ends, which shrinks the observable `offset`/`length` on any document with this shape (#643). [#654][#654]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#654]: https://github.com/spencerbeggs/effected/pull/654

## 0.13.0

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

## 0.12.0

### Features

- Adds `quoteCompat: "yaml-1.1"` to `YamlStringifyOptions`. When set, the stringifier additionally quotes plain scalars that a YAML 1.1 resolver (js-yaml, PyYAML, libyaml) would implicitly coerce to a non-string — `yes`/`no`/`on`/`off` booleans, 1.1 timestamps, sexagesimals like `1:30`, underscored numbers, and other YAML 1.1 type ambiguities that this package's own YAML 1.2 rules would otherwise leave unquoted:

```ts
import { Yaml } from "@effected/yaml";
import { Result } from "effect";

const result = Yaml.stringifyResult({ enabled: "yes" }, { quoteCompat: "yaml-1.1" });
if (Result.isSuccess(result)) {
	result.success; // "enabled: 'yes'\n" — quoted so a 1.1 consumer reads it back as a string
}
```

- The option is strictly additive to the existing quoting rules, composes with `quoteStyle` (which still picks the quote character), and is available anywhere stringify options are accepted, on both the value path (`Yaml.stringify`, `Yaml.stringifyResult`) and the node path (`YamlDocument`, `YamlFormat`).

### Bug Fixes

- `YamlDocument.stringify` now honors `quoteStyle` — the document-path options adapter previously dropped the field, so node-path callers always got single quotes regardless of what they passed [#517][#517]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#517]: https://github.com/spencerbeggs/effected/pull/517

## 0.11.0

### Features

- Added lint config inference: `YamlLint` can now infer a `YamlLintConfig` from existing YAML documents instead of requiring one to be hand-written.
  - `YamlLint.observe(text, rules)` runs every rule's optional `infer` hook over `text` and returns `StyleEvidence` — a monoid (`StyleEvidence.empty` / `StyleEvidence.combine`) so multi-file evidence merges with an `observe`-per-file, `combine`, resolve loop.
  - `YamlLint.resolveStrict(evidence, base?)` overlays unanimous picks onto `base` (default `YamlLintConfig.default`), failing with the new `YamlStyleConflictError` when an observed dimension disagrees across the corpus. Unobserved dimensions fall back to `base`, and an explicit `"off"` in `base` always outranks inference.
  - `YamlLint.resolveLenient(evidence, base?)` picks the dominant (plurality) spelling per observed dimension and cannot fail.
  - `YamlLint.inferStrict(text, rules, base?)` and `YamlLint.inferLenient(text, rules, base?)` are single-text conveniences combining `observe` and the matching resolver; `inferLenient` also returns `residual` — the diagnostics the inferred config still produces against `text`.

  ```ts
  import { YamlLint } from "@effected/yaml";

  const evidence = YamlLint.observe(text, YamlLint.builtins);
  const result = YamlLint.resolveStrict(evidence);
  // Result.Result<YamlLintConfig, YamlStyleConflictError>
  ```
  Custom rules opt into inference by implementing the new optional `infer` hook on `YamlRule`, yielding `StyleVote` or `StyleFloor` observations. Rules with no detectable style (`truthy`, `key-duplicates`, `line-length`, …) stay default-driven. [#476][#476]
- Added an opt-in `requoteScalars` option to `YamlFormattingOptions`, read by `YamlFormat.format` / `YamlFormat.formatToString`. By default, formatting preserves an already-quoted scalar's own quote style and `quoteStyle` only governs quotes the stringifier introduces. Setting `requoteScalars: true` makes `quoteStyle` apply to scalars already quoted in the source, but only when the re-quote provably preserves the parsed value: single→double applies proper double-quote escaping, and double→single is skipped whenever the value carries characters single-quoted style cannot express (newlines, tabs, control and other non-printable characters). Plain scalars, block scalars, and scalars carrying a tag, anchor, or spanning multiple source lines are left untouched.
  ```ts
  import { YamlFormat, YamlFormattingOptions } from "@effected/yaml";

  const options = YamlFormattingOptions.make({ quoteStyle: "double", requoteScalars: true });
  const formatted = YamlFormat.formatToString("key: 'value'\n", undefined, options);
  // key: "value"
  ```
  The option is deliberately absent from `Yaml.stringify` (which serializes plain values) and `YamlFormat.modify` (which takes a bare `YamlStringifyOptions`) — it only applies where a source quote exists to re-quote. [#476][#476]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#476]: https://github.com/spencerbeggs/effected/pull/476

## 0.10.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.9.0

### Breaking Changes

- ### Comments moved from `YamlPair` onto the key and value nodes
  `YamlPair` no longer carries `commentBefore`, `comment` or `spaceBefore` — it is `key` and `value`, nothing else. Every other node class (`YamlScalar`, `YamlMap`, `YamlSeq`, `YamlAlias`) carries the full triple. Code that read `pair.comment` must now read it off `pair.key` or `pair.value`:
  ```ts
  // before
  const trailing = pair.comment;

  // after
  const trailing = pair.value?.comment ?? pair.key.comment;
  ```
  `YamlAlias` gaining the triple is also a fix: alias comments were previously dropped entirely, both on capture and on emission, and now round-trip.

  Attribution follows one rule: an own-line comment above an entry leads that entry's **key** node; a trailing comment belongs to the last node on its line — the value when the value ends the line (`a: 1 # t`), the key when the value renders below it (`push: # only main`).
  ### `YamlDocument` comment fields renamed
  - `comment` (the leading header block) is now `commentBefore`
  - `commentAfter` (the trailing block) is now `comment`

  These now match the names the node classes use. Attribution is marker-aware: `commentBefore` is a header sitting ahead of a `---` marker; a header after the marker leads the root node; a header with no marker leads the first entry's key.

### Bug Fixes

- A document-root block scalar's header comment (`| # note`) had no emission path and was silently dropped on format — now emitted across the bare, `---`, and tag/anchor spellings (#349)
- The explicit-key branch of the block-mapping stringifier never emitted the value's own leading comment, losing it on a single format pass (#348)
- A mapping whose last pair had a null value swallowed the terminal comment while looking for a value that wasn't there, on ordinary YAML like `x:\n# c\n` (#348)
- A flow collection whose closing bracket sits at column 0 (`x: {\n  a: 1\n}`) was rejected; a closing bracket is not content and the spec sets no indentation floor on it (#340)
- A document header comment above a `---` marker was stored as the document's *trailing* comment, so every format pass relocated it below the marker. Headers on both sides of a marker were merged into one block and emitted above it; each now keeps its own side
- An entry carrying trailing comments on both its key and its value below (`a: # kc` / `   1 # vc `) emitted only the key's, hoisting the value onto the key's line and dropping its comment
- An inline flow collection carrying a trailing comment (`a: {b: 1} # t`) was expanded into a multi-line flow with the comment moved inside the brackets. A comment after the closing bracket cannot swallow it, so only a comment *inside* forces that layout now
- A header comment over a scalar document root was dropped unless the document had a `---` marker; the emission slot was gated on the marker
- An after-marker comment was discarded when the document had no content and a pre-marker header already existed (`# a\n---\n# b\n` kept only `# a`)
- A blank line below an after-marker comment was attributed to the pre-marker block, moving it across the marker and never reaching a fixed point
- Under a value's leading comment block, the value's own trailing comment was printed on the key's line instead of its own (`a:\n  # lead\n  1 # vc`)
- A trailing comment on an alias key (`*x : # c`) collapsed onto the value's line; an alias key emits in implicit form, so it owns its line like any scalar key

Both `push: # only main` and an own-line comment above a value now round-trip byte-intact through a format pass. Previously the two source shapes collapsed to the same AST, so formatting one always rewrote it into the other. [#384][#384]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#384]: https://github.com/spencerbeggs/effected/pull/384

## 0.8.0

### Breaking Changes

- `comment` on `YamlScalar`, `YamlMap`, `YamlSeq` and `YamlPair` is now **strictly trailing** (same-line, after the node). It previously carried both leading (own-line) and trailing comments; leading comments now live on a new `commentBefore` field. A new `spaceBefore` boolean flags a blank line preceding the node (and its `commentBefore` block, when present). `YamlAlias` carries no comment fields.

  `YamlDocument` gains `commentAfter` for comments trailing the document's `...` end marker; the existing `comment` field keeps its prior meaning (the leading document header).

  `YamlVisitor`'s `Comment` event now carries a `placement: "leading" | "trailing"` field alongside `text`.

  Code that constructed nodes with `comment` expecting leading placement, or that read `comment` looking for an own-line comment, must switch to `commentBefore`:
  ```ts
  import { Effect } from "effect";
  import { YamlDocument, YamlMap } from "@effected/yaml";

  const program = Effect.gen(function* () {
  	const doc = yield* YamlDocument.parse("a: 1\n\n# section\nb: 2\n");
  	const map = doc.contents as YamlMap;
  	const [a, b] = map.items;

  	// Before: `b.comment` held " section" (own-line comment misfiled as trailing).
  	// After: own-line comments attach forward and live on `commentBefore`.
  	b?.commentBefore; // " section"
  	b?.comment; // undefined
  });
  ```

### Features

- ### Comment fidelity (#127)
  `YamlFormat.formatToString` and `modify` now round-trip leading, trailing and own-line comments, plus the blank lines around them, byte-faithfully — raw post-`#` text, alignment and no-space comment styles are all preserved. Own-line comments attach forward to the following node; a comment left dangling at the end of a scope escapes to the enclosing one. This is controlled by the existing `preserveComments` option: `true` (the default) gives full round-trip fidelity, `false` strips every comment. Canonical output (`forceDefaultStyles`) stays comment-free as before. Six deliberate divergences from the reference `yaml` package are recorded at the head of `src/internal/composer/comments.ts`.
  ### Lint system (#129)
  A new yamllint-class lint engine, plus a public token stream it's built on:
  ```ts
  import { YamlLint, YamlLintConfig, YamlTokens } from "@effected/yaml";

  // Positioned lexical tokens — a sync `Result` primitive that always
  // succeeds; lexical errors surface as `"error"`-kind tokens in the array
  // so malformed input is still lintable. `YamlTokens.stream` is the derived
  // `Stream` form for incremental consumers.
  const tokens = YamlTokens.tokenize("a: 1\n");

  // Run the built-in catalog (or your own rules, concatenated onto it) under
  // a preset config.
  const diagnostics = YamlLint.run(text, YamlLint.builtins, YamlLintConfig.default);

  // Apply every non-overlapping fix. Fails with `YamlParseError` when the
  // input has a fatal parse error; otherwise surgical and comment-safe —
  // it never reformats, only ever applies edits through `YamlEdit.applyAll`.
  const fixed = YamlLint.fix(text, YamlLint.builtins, YamlLintConfig.default);
  ```
  14 built-in rules ship: `parse-validity` (always-on, cannot be disabled or demoted), `line-length`, `trailing-spaces`, `empty-lines`, `eof-newline`, `document-start`, `document-end`, `key-duplicates`, `quoted-strings`, `truthy`, `comments-spacing`, `colon-spacing`, `hyphen-spacing` and `indentation` (style-only — reports but does not fix). Two presets ship as statics — `YamlLintConfig.default` and `YamlLintConfig.relaxed` (style rules demoted to warnings) — and config validation is rule-aware: an unknown option key or an out-of-range numeric option on a built-in rule fails with a typed error naming the rule and the field, rather than silently decoding to `{}`.
  ### Whole-stream validation (`Yaml.parseAllResult`)
  The sync `Result` twin of `Yaml.parseAll`: fails typed with `YamlParseError` when **any** document in the stream carries a fatal diagnostic, making it a whole-stream validity check — a `Success` means every document parsed clean.
  ```ts
  import { Yaml } from "@effected/yaml";
  import { Result } from "effect";

  const result = Yaml.parseAllResult("a: 1\n---\nb: 2\n");
  if (Result.isSuccess(result)) {
  	result.success; // [{ a: 1 }, { b: 2 }]
  }
  ```
  Empty input parses as one empty document: `Yaml.parseAllResult("")` succeeds with `[null]`, matching `Yaml.parse("")` → `null`.
  ### Multi-document format support
  `YamlFormat.format`/`formatToString` now format every document of a `---`-separated stream, re-emitting each document's own framing (`---`, `...`, comment blocks) in order — previously a multi-document stream silently truncated to its first document on write-back, a data-loss bug on write. Two shapes still return the input byte-identical because they cannot be re-emitted faithfully: a stream with any fatally-invalid document, and directive-carrying input (see Bug Fixes below). `modify`/`modifyToString` stay single-document and now fail typed with a new `MultiDocumentStream` diagnostic — a `YamlPath` names no particular document of a stream.

  A comment between a `---` marker and the first content node hoists above the marker on the first format pass — the existing single-document behavior, inherited by the stream path. Blank lines, meaning, and the fixed point from the second pass on are all preserved; the output is not byte-identical to the input for that specific shape.
  ### Block-scalar header comments (#341)
  A trailing comment on a block-scalar header (`key: | # c`, `key: > # c`, `- | # c`, `- > # c`, every chomp/indicator spelling, and the explicit-key branch) now captures and re-emits byte-faithfully, closing the last recorded comment-fidelity divergence from #127. Explicit chomp (`|+`) and indentation (`|2`) indicators are preserved on the fidelity path too, carried by a new optional `blockIndent` field on `YamlScalar` (additive); when a pair comment and a scalar header comment coexist, the pair comment keeps the key line and the header spills to its own indented line so both survive.

### Bug Fixes

- Block-mapping keys whose rendered form exceeds 1024 characters now spill to explicit-key form (`? key` / `: value`) in both stringify paths, so spec-strict parsers accept the output (YAML 1.2 §8.1.3) — pnpm 11 lockfile snapshot keys were the driving case (#323).
- Compact continuation lines under an explicit key now pad a structural 2 columns regardless of the `indent` option, a deliberate divergence from the reference implementation (whose output fails its own strict reparse at an indent other than 2).
- A trailing comment on the last key of a nested block mapping made the parser swallow the following dedent — the next sibling was silently absorbed into the nested mapping and its value shredded, with `parseResult` reporting success throughout. Root cause was in the CST value loop's trivia consumption.
- An empty-valued key followed by a same-or-lesser-indented sibling absorbed the sibling as its own value (`key:\nother: 1` parsed to `{"key":"other","":1}` instead of `{"key":null,"other":1}`) (#339); the composer's pending-pair value consumption now refuses cross-line nodes that carry their own value separator.
- Chomp-indicator parsing read the whole block-scalar header line, so a `+`/`-` inside a header **comment** flipped keep/strip chomping and silently changed a document's semantics on re-emit.
- Blank-line fidelity: a blank line separating a leading comment block from the first key (the common `dependabot.yml`-style file-header convention), and a blank line before a block collection's terminal own-line comment run, are now preserved through format.
- `format`/`formatToString` previously dropped `%YAML`/`%TAG` directive lines while re-emitting the shorthand tags that depend on them, turning a valid document into one no parser can read; both now leave directive-carrying input byte-identical instead of corrupting it. `modify`/`modifyToString` fail typed with a new `DirectiveCarryingDocument` diagnostic. Directive re-emission is future work.
- A new 43-test oracle-differential suite, with expectations authored offline against `yaml@2.9.0` and `js-yaml`, guards the parser against the class of round-trip-blindness bug that hid the two parser issues above.

### Documentation

- README gained a "Migrating from Prettier" mapping table: `tabWidth` → `indent`, `singleQuote` → `quoteStyle`, indented block sequences → `indentSequences: true`; `printWidth`/`proseWrap` have no analog on the format path. [#338][#338]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#338]: https://github.com/spencerbeggs/effected/pull/338

## 0.7.0

### Bug Fixes

- Fixed parsing of block mappings that use explicit-key syntax (`? key` / `: value`) with a compact collection starting on the `:` line (YAML 1.2 `s-l+block-indented`). Previously the compact mapping's first key was consumed as a scalar value and the remainder became a phantom null-keyed entry, so two such entries failed with a spurious `DuplicateKey` — the shape pnpm 11 writes for lockfile snapshot keys longer than 1024 characters, which made real `pnpm-lock.yaml` files unparseable. Nested explicit entries also no longer swallow a following `?` key belonging to an ancestor mapping, and a genuine duplicate-null-key report now points at the offending `:` indicator instead of position 0:0.
- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `Yaml` and `YamlDocument`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.6.1

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.6.0

### Breaking Changes

- ### `YamlNode`'s recursive references are typed as codecs
  The recursive references in the node model were annotated as type-only schemas, which discarded the encoded side of the codec and made `YamlNode` the odd one out against the `@effected/toml` and `@effected/markdown` node models.

  They are now codecs carrying both sides. The exported `YamlNode` value's type changes accordingly, so an explicit annotation naming the old form no longer matches:
  ```ts
  // before
  const node: Schema.Schema<YamlScalar | YamlMap | YamlSeq | YamlAlias> = YamlNode;

  // after
  const node: typeof YamlNode = YamlNode;
  ```
  Code that consumes `Yaml.parse`, `YamlFormat` or the node classes without annotating the schema value itself is unaffected.

### Features

- `YamlScalarEncoded`, `YamlMapEncoded`, `YamlSeqEncoded` and `YamlAliasEncoded` are exported — the encoded companions of the four node classes, usable wherever the encoded side needs naming [#175][#175]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#175]: https://github.com/spencerbeggs/effected/pull/175

## 0.5.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.5.0

### Features

- ### `quoteStyle`: choose the fallback quote character for plain scalars
  `YamlStringifyOptions` gains a `quoteStyle` field selecting the quote style used when a `plain`-styled scalar turns out to require quoting. It answers the one question the existing options could not: consumers migrating off the `yaml` npm package ran it with `singleQuote: false` and got double-quoted fallbacks, so every quoted scalar in their files was reformatted on the first write.
  ```ts
  import { Yaml } from "@effected/yaml";

  const value = { allowBuilds: { "@parcel/watcher": true } };

  yield* Yaml.stringify(value);
  // allowBuilds:
  //   '@parcel/watcher': true

  yield* Yaml.stringify(value, { quoteStyle: "double" });
  // allowBuilds:
  //   "@parcel/watcher": true
  ```
  The default is `"single"`, so output is byte-identical for every caller that does not opt in. `quoteStyle` governs the plain fallback only: scalars needing no quoting stay plain, and an explicit `defaultScalarStyle` of `"single-quoted"` or `"double-quoted"` still wins. On that plain fallback path, values carrying a tab, a carriage return or any other C0 control character are always emitted double-quoted whichever `quoteStyle` is set, since only double quotes can escape them into a form that round-trips exactly. Mapping keys take the same fallback as values, which is where the reformatting was most visible.

  `YamlFormattingOptions` derives the field along with the rest of the stringify options. On the document path it applies to scalars with no style of their own — a value `YamlFormat.modify` just inserted — since composed nodes keep the style they were parsed with.

  The new `QuoteStyle` schema (`"single" | "double"`) is exported alongside `ScalarStyle` and `CollectionStyle`.
  ### `parseSync` and `stringifySync` are now `parseResult` and `stringifyResult`
  The two synchronous `Result`-returning entry points take the kit-wide spelling:
  ```ts
  Yaml.parseSync(text, options?)      // -> Yaml.parseResult(text, options?)
  Yaml.stringifySync(value, options?) // -> Yaml.stringifyResult(value, options?)
  ```
  Signatures, semantics, return types and error types are unchanged; only the names move. `@effected/jsonc` and `@effected/markdown` already spelled this capability `parseResult` / `stringifyResult`, and `Sync` named a distinction that does not exist — the `Effect` form is synchronous too, so the return type is the only thing that actually differs. The `Sync` suffix is also spoken for elsewhere in the kit, where `@effected/workspaces` uses it for genuinely IO-performing functions that return nullables rather than a `Result`.
  ### `Yaml.parse` is now defined in terms of `Yaml.parseResult`
  `Yaml.parse` previously drove the composer, the failure-record collection and the alias-expansion budget inline, duplicating the engine call that `parseResult` already made — two live copies of one parse path, which is exactly how a fidelity fix lands in one copy and not the other. `Yaml.parse` is now `Effect.fromResult(Yaml.parseResult(...))` behind its existing `Yaml.parse` tracing span, matching `Jsonc.parse`, so `parseResult` is the package's single parse path and the two forms cannot diverge.

  This is an internal restructuring: the `Yaml.parse` signature, its error channel and its span are unchanged. The equivalence was verified by differentially comparing the new and previous implementations across all 402 yaml-test-suite fixtures under both `uniqueKeys` settings, plus the alias-expansion bomb, bounded `maxAliasCount`, duplicate-key promotion and C0-control-character inputs. The conformance harness stays at 1226/1226.

### Bug Fixes

- ### Carriage returns and interior tabs are no longer emitted as plain scalars
  `Yaml.stringify` emitted a string containing a carriage return or an interior tab as an unquoted plain scalar. The carriage-return case was silent data corruption: `stringify` produced `cr: has<CR>carriage`, and parsing that back returned `has carriage` — the carriage return normalised to a space, with no error raised on either leg. The tab case round-tripped through this package but produced text other YAML parsers reject outright, `yaml` (via Prettier) reporting `MULTILINE_IMPLICIT_KEY — Implicit keys need to be on a single line`.

  The quoting gate tested only `isControlChar`, which deliberately excludes tab (`0x09`) and carriage return (`0x0D`) because the block-scalar and single-quoted-multiline paths can represent both. A leading or trailing tab was already caught by a separate whitespace check, leaving the interior tab and every carriage return unquoted. Both are now tested explicitly at that gate, so such values take the double-quoted fallback and round-trip exactly. Only single-line values reach the gate, so multi-line strings containing tabs still use block scalars as before.

  Values containing NUL, bell, escape and the other C0 control characters were already quoted correctly and are unchanged; they now have regression coverage alongside the two fixed cases. The yaml-test-suite conformance harness stays at 1226/1226.
  ### The merge key is no longer quoted on re-emission
  `YamlFormat.format` / `.formatToString` and `YamlDocument#stringify` rewrote a plain `<<` mapping key as `'<<'`. A plain `<<` resolves to `tag:yaml.org,2002:merge` and splices the aliased mapping into its parent; `'<<'` is an ordinary string key that merges nothing. Formatting a document therefore changed what it meant, with no error raised — the output still parsed and still round-tripped, which is why nothing caught it. Merge keys are common in Docker Compose, GitLab CI and Kubernetes manifests, so a format-on-save over a repository of such files silently broke every one of them.

  `<<` was reaching the "leading indicator character" branch of the plain-scalar quoting gate. The fix is a carve-out at the mapping-key boundary rather than a relaxation of that gate: a key that is a plain-styled scalar with no tag and no anchor, whose value is exactly `<<`, is emitted plain. Both the block and the flow mapping branches route through one helper, so the two cannot disagree.

  The carve-out is deliberately narrow, and reads the key's source style:
  - An explicitly quoted `'<<'` or `"<<"` key keeps its quotes — the author wrote a literal string key, and that is preserved.
  - `<<` in **value** position is untouched. Plain and quoted resolve to the same string there, so no semantics ride on it.
  - The **value path** (`Yaml.stringify` over a plain JS object) still quotes a `"<<"` key. That direction is the mirror image: a JS key `"<<"` carries no merge intent, so emitting it plain would *create* merge semantics the input never had.

  This was pre-existing on the `0.4.0` line, not a consequence of the `quoteStyle` work above — verified by running the repro through the pre-change sources, which produce byte-identical output. The yaml-test-suite corpus contains no merge-key fixtures at all (merge is a YAML 1.1 type-repository feature, outside YAML 1.2 core), so conformance was structurally incapable of catching this; coverage is added directly instead. Conformance stays at 1226/1226. [#125][#125]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.4.0

### Breaking Changes

- ### `YamlEdit.applyAll` rejects overlapping edits
  `YamlEdit.applyAll` now checks the sorted edit array for overlapping spans
  and throws as a defect when it finds one, instead of silently producing
  corrupt text. Previously two edits covering the same range were applied one
  after the other in reverse-offset order, and the result depended on how far
  they overlapped.
  ```ts
  import { YamlEdit } from "@effected/yaml";

  // Overlapping spans: [0, 5) and [3, 8)
  YamlEdit.applyAll("port: 3000\n", [
  	YamlEdit.make({ offset: 0, length: 5, content: "host" }),
  	YamlEdit.make({ offset: 3, length: 5, content: "x" }),
  ]);
  // throws: YamlEdit.applyAll received overlapping edits at offsets 0 and 3
  ```
  This only reaches hand-constructed edit arrays — `YamlFormat` never emits
  overlapping edits, so anything flowing from the formatter is unaffected.
  Overlapping edits are a programmer error, and a defect is how the kit
  reports one. This matches `@effected/toml`, so all four format packages now
  take the same posture.

### Features

- ### `Yaml.bind(target)`
  Added `Yaml.bind`, which composes `Yaml.schema(target)` once and hands back
  a `YamlBoundCodec` carrying that `schema` plus `decode` and `encode`
  functions already derived from it. Call sites stop reaching for
  `Schema.decodeEffect` / `Schema.encodeEffect` around a domain schema every
  time they touch a YAML file.
  ```ts
  import { Yaml } from "@effected/yaml";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ port: Schema.Number });
  const config = Yaml.bind(Config);

  const program = Effect.gen(function* () {
  	const value = yield* config.decode("port: 3000");
  	// => { port: 3000 }
  	return yield* config.encode(value);
  	// => "port: 3000\n"
  });
  ```
  Both directions fail with `Schema.SchemaError`, exactly as
  `Schema.decodeEffect` / `Schema.encodeEffect` over `Yaml.schema` do, and the
  target's decoding and encoding service requirements flow through to `RD` and
  `RE`.

  `bind` covers the plain single-document form only — default parse options on
  the way in, default stringify options on the way out. Multi-document streams
  stay on `Yaml.allFromString`, composed directly.

  Like the other schema factories, `bind` is schema-producing: each call
  composes a fresh schema and derives a fresh pair of directions. Bind the
  result to a `const` and reuse it — that single binding is the point. [#122][#122]

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.3.1

### Documentation

- Clarify that `lineWidth` scalar folding is a value-path-only feature:
  `Yaml.stringify`/`Yaml.stringifySync` honor it, while `YamlDocument#stringify`
  and the `YamlFormat` helpers accept the option but never fold — callers
  needing folded output on that path should render the plain value instead
  (`Yaml.stringify(doc.toValue(), options)`).
- Fixed two `{@link Result}` cross-package references that produced
  `ae-unresolved-link` warnings in the production build; the package now
  builds warning-free. [#112][#112]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#112]: https://github.com/spencerbeggs/effected/pull/112

## 0.3.0

### Features

- `Yaml.parseSync` and `Yaml.stringifySync` — synchronous escape hatches returning a `Result` instead of an `Effect`, for config-time callers that cannot `await` (a `vitest.config.ts` is the motivating case). They run the same engine as the Effect variants and honor the package contract: malformed or adversarial input (fatal diagnostics, duplicate keys, a "billion laughs" alias-expansion blow-up, a circular reference, or a value nested past the recursion budget) yields a `Failure` carrying the typed `YamlParseError` / `YamlStringifyError` — never a thrown defect.

  `YamlStringifyOptions.lineWidth` now performs real column-based scalar folding. A positive value folds long plain, double-quoted and block-folded (`>`) scalars at approximately that column, inserting only semantically transparent line breaks (round-trip is preserved); block-literal (`|`) content is never folded.
  - `parseSync(text, options?): Result<unknown, YamlParseError>`
  - `stringifySync(value, options?): Result<string, YamlStringifyError>`

  ### lineWidth default is now 0 (never wrap)
  `lineWidth` previously had no effect — it was threaded into the stringifier but never read, so output never wrapped. Its default changes from `80` to `0`, where `0` (and any value `<= 0`) means never wrap. Output for the default path, and for anyone already passing `lineWidth: 0`, is byte-identical to before. A caller passing a positive `lineWidth` now opts into folding, where previously the value was inert. [#106][#106]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#106]: https://github.com/spencerbeggs/effected/pull/106

## 0.2.0

### Features

- ### `indentSequences` formatting option
  `YamlStringifyOptions` and `YamlFormattingOptions` gain `indentSequences`, controlling how block sequences nested under a mapping key are presented. The default, `false`, keeps the kit's existing byte-compatible output (sequence items at the key's column); `true` indents them one level, matching the `yaml` npm package's default.
  ```ts
  import { Yaml, YamlStringifyOptions } from "@effected/yaml";

  const options = YamlStringifyOptions.make({ indentSequences: true });
  Yaml.stringify({ key: ["a", "b"] }, options);
  // key:
  //   - a
  //   - b
  ```
  Top-level sequences stay at column zero in both modes. Existing output is unchanged unless `indentSequences` is set explicitly. [#91][#91]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#91]: https://github.com/spencerbeggs/effected/pull/91

## 0.1.0

### Features

- Zero-dependency YAML 1.2 parsing, editing and formatting expressed as Effect schemas and pure functions. Parse a single document or a multi-document stream into plain values or an offset-preserving AST, resolve anchors and aliases, strip comments, compute byte-minimal edits, format, modify by path, walk a document as a `Stream`, and decode straight into a validated domain schema. The lexer, CST parser, composer and stringifier are vendored into the package with attribution — `effect` is the only runtime dependency.
  ### Decode straight into a domain schema
  `Yaml.schema` composes with your own `Schema`; `Yaml.stringify` goes the other way, failing typed on circular references rather than throwing.
  ```ts
  import { Yaml } from "@effected/yaml";
  import { Effect, Schema } from "effect";

  const Config = Schema.Struct({ port: Schema.Number });
  const ConfigFromYaml = Yaml.schema(Config);

  const program = Effect.gen(function* () {
    return yield* Schema.decodeUnknownEffect(ConfigFromYaml)("port: 3000 # dev server");
  });

  Effect.runPromise(program).then(console.log);
  // { port: 3000 }
  ```
  ### Hostile input fails typed
  An alias bomb — nested anchors whose expansion multiplies at every level — is bounded by an expansion budget and surfaces as a `YamlParseError`, not an out-of-memory kill. Collection nesting past the depth cap yields a `NestingDepthExceeded` diagnostic instead of a stack overflow, and `Yaml.stringify` caps the mirror-image recursion when encoding back to text.
  ```ts
  import { Yaml } from "@effected/yaml";
  import { Effect } from "effect";

  const bomb = ["a: &a [x,x,x,x,x,x,x,x,x]", "b: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]", "z: [*g,*g,*g,*g,*g,*g,*g,*g,*g]"].join("\n");

  Effect.runPromise(Effect.result(Yaml.parse(bomb))).then(console.log);
  // Failure with YamlParseError, whose `diagnostics` carry:
  // { code: "AliasCountExceeded", message: "Alias expansion exceeded budget of ... nodes" }
  ```
  `Yaml.parse` / `Yaml.parseAll` recover single documents or `---`-separated streams into plain values, aggregating every diagnostic into one `YamlParseError`. `YamlNode` is the offset-preserving AST (`YamlScalar`, `YamlMap`, `YamlSeq`, `YamlPair`, `YamlAlias`); `YamlDocument` adds the recovered `errors` and `warnings`; `YamlEdit` / `YamlFormat` compute comment-preserving edits; and `YamlVisitor` streams AST events. Every fallible entry point carries a real error channel — nothing reaches your process as a defect. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
