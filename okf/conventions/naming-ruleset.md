---
type: Convention
title: One name per concept across the kit
description: "Draft naming ruleset for the namespace-shaped API: one rule per concept, the spellings each rule retires, the number of members it touches and the Effect source it follows, with a recommendation for every choice the owner still has to approve."
status: draft
stale_after: "2027-06-28T00:00:00Z"
tags:
  - architecture
  - dx
  - compat
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-27T00:00:00Z"
  - id: effect-src
    resource: ../../.repos/effect/packages/effect/src
  - id: kit-src
    resource: ../../packages
  - id: git-command
    resource: ../../packages/git/src/GitCommand.ts
generated:
  by: okfit/claude-code
  at: 2026-12-28T17:18:07Z
x-okfit-integrity:
  generated:
    body: 530dcb3308439008
---

# One name per concept across the kit

## Rule

Name every public member by the tables below. A module is reached as a
namespace, so a function is a bare verb inside it (`AtomicFile.write`,
`Git.layer`), and a module's main class shares its name
(`SemVer.SemVer`).[^owner-ruling] Choose the clearest name, not the one that
keeps a call site unchanged.[^owner-ruling]

This ruleset is a draft. Convert no member by it until the owner has approved
it. Each choice is listed under [Choices](#choices) with the recommendation
first and the rejected alternative second.

Paths in the Effect column are relative to `packages/effect/src` at Effect
4.2.2.[^effect-src] "Affected" counts the public members a rule renames.
[How the counts were made](#how-the-counts-were-made) says how.

### Names that already have several spellings

| Concept | Rule | Spellings it retires | Affected | Effect |
| --- | --- | --- | --- | --- |
| Text to model | `parse` for text, `decode` for unknown values and bytes. The bare name is the `Effect` form, and the `Result` form is `parseResult` or `decodeResult`. A parser whose only miss is absence returns `Option` and one that cannot fail returns the value, both under the bare name with no `Result` twin. | `parseSync`; `decode` and `decodeResult` on text (`ActionManifest`); `decode` as an error constructor (`GitHubError`, `GitHubGraphQLError`) | 5 renamed, 9 gain a `Result` twin | `SemVer.ts:373` `parse`; `Schema.ts:1741` `decodeUnknownResult`; `Number.ts:742` `parse` as `Option`; `encoding/Ndjson.ts:334` `decode` |
| String codec schema | The constant is `FromString`. | `JsoncFromString`, `YamlFromString`, `TomlFromString`, `MarkdownFromString`, `TsconfigJsonFromString` | 5 (12 already conform) | `chat/ChatThread.ts:119` `FromString` |
| Other codecs | A codec constant is `FromX`, where X is the encoded side: `FromRecord`, `FromValue`, `FromField`. `schema` is only a function that returns a `Config` (`ActionInput.schema`). | `schema` as a record codec (`Manifest`, `Package`, `PackageManifest`, `Person`); `schema` as a decoder builder (`MarkdownFrontmatter`, which becomes `decodeWith`) | 5 (5 `FromX` and `ActionInput.schema` stay) | `cluster/Snowflake.ts:115` `SnowflakeFromBigInt`; `Config.ts:868` `schema` |
| Structured to model | `make` from fields, `fromX` from another value, named for its source. `empty` stays. | `of` (17), `assemble` (2), `named` (2) | 21 | `SemVer.ts:310` `make`; `SemVer.ts:410` `fromInput`; `Chunk.ts:318` `empty` |
| Edit entry points | One `XFormat` module holds `format` and `modify` and their variants. | `JsoncFormatter`, `JsoncModifier` (become `JsoncFormat`) | 4, in 2 modules | `SemVerRange.ts:455` `format`. Effect has no edit module |
| Layers | `layer` is always a prefix, never a suffix. `layer` alone is the default layer, `layerWith` takes options, `layerFromX` names its source. A layer that needs a runtime is `layer` in the `/node` entry. | `testLayer`, `formatterLayer`, `clientLayer` (2), `appClientLayer`, `cachedClientLayer`, `localExecLayer`, `resolverLayer`, `layerLive`; `layerFrom` with no source (8) | 17 | `Path.ts:931` `layer`; `cluster/SqlRunnerStorage.ts:1023` `layerWith`; `observability/Otlp.ts:147` `layerFromConfig` |
| No-op, stub and in-memory services | `layerNoop` does nothing and is safe in production. `layerTest` takes overrides and is for tests. `layerMemory` works, in memory. The bare service value is `makeNoop` or `makeTest`. A double that returns a handle with its log is `makeRecording`. | `noop` as a layer (4), `layerNone` (3), `none` as a service (1), `recording` (6) | 14 | `cluster/MessageStorage.ts:1392` `layerNoop`; `graphql/GraphQLClient.ts:892` `layerTest` and `:841` `makeTest`; `persistence/KeyValueStore.ts:376` `layerMemory`; `FileSystem.ts:728` `makeNoop` |
| Disk read | `read` takes the exact location. `load` starts from a directory or options, finds the file, reads it and decodes it. An absent file as `Option` takes the suffix `Option`. | `load` of one given path (`TsconfigLoader`, `TsconfigLoaderSync`, `LayerPolicy`); `resolve` that finds and reads (`MarkdownlintConfigFile`); `readFileStringOption` (becomes `readTextOption`); `read` over a value in hand (`PnpmPackageMap.read` and `readResult` become `decodeLenient` and `decodeResult`, `PnpmSettingsCatalog.read` becomes `get`) | 8 | `FileSystem.ts:321` `readFileString` takes a path; `Schema.ts:1707` `decodeOption`. Effect has no public `load` in this sense |
| Lint entry | See [the lint verb](#names-that-had-no-rule). | `run` on a lint or check module | 4 | see below |
| Errors | Every error class ends in `Error`, and its tag equals its class name. | `XFailed` (8), `XFailure` (4), bare nouns such as `Cancelled` and `S3NotFound` (27) | 39 of 369 | `sql/SqlError.ts:424` `SqlError`; `crypto/CryptoError.ts:202` `CryptoError` |

### Names that had no rule

| Concept | Recommended | Affected | Effect |
| --- | --- | --- | --- |
| Throwing twin of a `Result` function | Suffix `Unsafe`: `parseResult` and `parseUnsafe`. No other name ends in `Unsafe`. | 0 twins exist. `TerminalText.replaceUnsafe` replaces unsafe characters and does not throw, so it is renamed `replaceUnsafeCharacters` | `SemVer.ts:384` `parseUnsafe`; `ByteSize.ts:252` `fromStringUnsafe` |
| String codec constant and factory | Constant `FromString`. Factory `schemaFromString(target, options?)`, or `schemaFromString(options?)` where the target is fixed. | 5 constants and 10 factories: `fromString` (4), `allFromString` (1, becomes `schemaAllFromString`), `schema` on `Jsonc`, `Toml`, `Yaml`, `TomlDocument` and `YamlDocument` (5) | `chat/ChatThread.ts:119` `FromString`; `http/HttpIncomingMessage.ts:80` `schemaBodyJson`, a function that takes a schema and starts with `schema` |
| Lint entry verb | `lint` for a rule run over a document that returns findings. `check` for one fixed policy over a model. | 4: `CommitRules.run` and `YamlLint.run` become `lint`, `PeerCheck.run` and `DuplicateCheck.run` become `check` | `ui/testing/Story.ts:632` `check`. Effect has no lint verb, and its `run` executes a program (`Stream.ts:11195`) |
| Modules that collide with an Effect root name | See the next table. | 5 names, and 2 more module files | `index.ts` |

### Modules that collide with an Effect root name

Under `export * as X` the namespace takes the module's name, so the file name
is what collides, whatever the file exports.

| Today | Recommended | Why | Effect |
| --- | --- | --- | --- |
| `semver/SemVer` | Keep `SemVer`, as a named exemption | Both modules mean the same thing, so a file needs one of them. The kit keeps [its own implementation](../decisions/semver-stays-independent-of-core-semver.md) | `index.ts:741` |
| `crypto/Hash` | `MessageDigest` | Effect's `Hash` is structural hashing, and one file can need both | `index.ts:315`; `crypto/Digest.ts:135` names the operation a digest |
| `store/Cache` | `SqlCache` | Effect's `Cache` is in memory. This one is a service over `SqlClient` | `index.ts:99`; `persistence/PersistedCache.ts` also names how the cache is kept |
| `github` type `Data` | Keep, as `Rest.Data` | It is a type in the `Rest` module, so no namespace takes the name | `index.ts:177` |
| `runtimes/Runtime` | `JsRuntime` | Effect's `Runtime` runs programs. This one is the literal `node`, `bun` or `deno` | `index.ts:657` |

Two module files collide although none of their exports do. They become
modules under `./*`, so they need a name too:

- `config-file/ConfigProvider` becomes `ConfigFileProvider`, because its
  callers import Effect's `ConfigProvider` in the same file (`index.ts:153`).
- `store/Bytes` becomes `Utf8Bytes`, because its one public export is a UTF-8
  codec (`index.ts:87`).

### Boolean positionals become option bags

A boolean parameter beside any other parameter moves into an options object,
as a named optional field. A function whose only parameter is a boolean keeps
it, as `Latch.makeUnsafe(open)` does (`Latch.ts:164`).

The counted case is `GitCommand`: 38 of its statics take at least one boolean
positional, and `push` takes four.[^git-command] So
`push(remote, refspec, force, ...)` becomes
`push(remote, refspec, { force: true })`. Another 14 public functions outside
`GitCommand` take one, a few as their only parameter. Effect's shape is
`FileSystem.remove(path, { recursive, force })` (`FileSystem.ts:341`).

## Choices

Each entry is the recommendation, then the rejected alternative.

- **Text to model.**
  - Recommended: `parse` is the `Effect` form and `parseResult` the `Result`
    form, because the kit traces public operations and
    [the sync form is already named](../decisions/sync-form-named-result.md).
  - Rejected: bare `parse` returning `Result`, as Effect's own text modules do,
    because every traced twin would then need a new suffix.
- **String codec constant.**
  - Recommended: `FromString`, because the namespace already says whose.
  - Rejected: `YamlFromString`, because `Yaml.YamlFromString` says it twice.
- **String codec factory.**
  - Recommended: `schemaFromString`, because the name says it returns a schema.
  - Rejected: `fromString`, close to `Schema.fromJsonString`, because Effect
    also uses `fromString` to convert a value (`BigDecimal.ts:1358`), which is
    what `fromX` means here.
- **Other codecs.**
  - Recommended: `FromRecord` for the record codecs, because it names the
    encoded side as `FromString` does.
  - Rejected: `schema`, because it does not say which side it reads and the
    kit uses it for several different things.
- **Structured to model.**
  - Recommended: `make` and `fromX`, because the name shows whether the input
    is fields or a source.
  - Rejected: `of`, because Effect uses it to wrap one element
    (`Chunk.ts:353`).
- **Edit entry points.**
  - Recommended: `JsoncFormat`, because the yaml, toml, markdown and
    package-json packages already have one `XFormat` module.
  - Rejected: split every package into a formatter and a modifier, because
    both return the same edits.
- **Layers.**
  - Recommended: `layer` as a prefix, and `layerInProcess` for
    `ConfigDependencyHooks.layerLive`, because its twin is `layerSubprocess`.
  - Rejected: `XLayer` and `layerLive`, because they do not sort or complete
    beside `layer`, and every layer that is not a double is live.
- **No-op, stub and in-memory services.**
  - Recommended: `layerNoop`, `layerTest`, `layerMemory` and `makeRecording`,
    because each says how the service behaves. Effect has no precedent for
    `makeRecording`, and its `FileSystem.layerNoop` (`FileSystem.ts:864`) takes
    overrides, which is `layerTest` here.
  - Rejected: `noop`, `layerNone` and `recording`, because they do not say
    whether the value is a layer, a service or a handle.
- **Disk read.**
  - Recommended: `read` for a given path and `load` for a search, because the
    caller learns whether the kit picks the file.
  - Rejected: `load` for anything that also decodes, because `ConfigFile.read`
    and `ActionManifest.read` decode too.
- **Throwing twin.**
  - Recommended: `Unsafe`, because Effect pairs `parse` with `parseUnsafe`.
  - Rejected: `OrThrow`, because Effect keeps it for unwrapping a value
    (`Result.ts:1236` `getOrThrow`).
- **Lint verb.**
  - Recommended: `lint` and `check`, because three of the five lint modules
    and six check entry points already use them.
  - Rejected: `run`, because in Effect it means executing a program.
- **Errors.**
  - Recommended: `XError` everywhere, because 330 of 369 already are and the
    error channel then reads the same in every package.
  - Rejected: bare nouns, which Effect uses for the reasons inside an error
    (`crypto/CryptoError.ts:35` `InvalidArgument`), because the kit's bare
    nouns are failures themselves.
- **`SemVer`.**
  - Recommended: keep the name. The cost is that a wrong auto-import can pick
    Effect's module, whose `parse` returns `Result` instead of `Effect`.
  - Rejected: `SemanticVersion`, because it hides the package's main concept
    to avoid an alias few files need.
- **`Hash`.**
  - Recommended: `MessageDigest`.
  - Rejected: `Digest`, because the module's callers import Effect's `Digest`
    from `effect/crypto` to provide it.
- **`Cache`.**
  - Recommended: `SqlCache`.
  - Rejected: `PersistentCache`, because it is easy to confuse with
    Effect's `PersistedCache`.
- **`Data`.**
  - Recommended: `Rest.Data`.
  - Rejected: `Rest.RestData`, because the namespace already says it.
- **`Runtime`.**
  - Recommended: `JsRuntime`.
  - Rejected: `RuntimeName`, because `Runtime` would still read as Effect's.
- **Boolean positionals.**
  - Recommended: an options object, because the call site names each flag.
  - Rejected: keep a single trailing boolean, because the next flag then
    breaks the signature or adds a second one.

## Names this ruleset leaves alone

- `CliUi.live`, `CliUi.liveDetached` and `CliUiTest.live` are not layers. They
  return a handle on a live screen region.
- `standIn` on `Git`, `CatalogResolver` and `CatalogAssemblyError` is not a
  stub service. It maps an error to a copy that is safe to put on a span.
- `*Sync` stays for functions that do blocking IO, as the
  [sync-primitive policy](sync-primitive-policy.md) says.

## Why

A caller who knows one package should be able to guess the next. Under a
namespace the short names are unambiguous, so one spelling per concept is
enough. Effect's usage is the default because every caller reads both.

## How the counts were made

The counts come from a syntax scan of every TypeScript file under the
packages' `src` directories, taken on 2026-12-28.[^kit-src] A member counts
when it is a public static of a class, or a property of a namespace object,
that a `package.json` export reaches through re-exports. The scan has no type
checker, so a member re-exported under another name counts under its own
name. The groups inside a row (fields or source, text or value) were sorted by
reading each signature.

[^owner-ruling]: conversation with the repository owner, 2026-12-27: the full
    Effect shape with the shared name, bare verbs inside namespaces, and a
    better developer experience ahead of unchanged call sites.
[^effect-src]: `.repos/effect/packages/effect/src`, Effect 4.2.2. Each row
    names its file and line.
[^kit-src]: `packages/*/src`.
[^git-command]: `packages/git/src/GitCommand.ts`.
