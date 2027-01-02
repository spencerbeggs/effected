---
type: Convention
title: One name per concept across the kit
description: "Naming ruleset for the namespace-shaped API: one rule per concept, the spellings each rule retires, the number of members it touches, the Effect source it follows and the alternative each choice rejects."
status: stable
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
  - id: owner-mount-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: owner-prefix-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: owner-wave-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: owner-result-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-29T00:00:00Z"
  - id: owner-options-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-29T00:00:00Z"
  - id: owner-node-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-29T00:00:00Z"
  - id: owner-leaf-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-30T00:00:00Z"
  - id: owner-sync-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2027-01-01T00:00:00Z"
  - id: owner-short-name-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2027-01-02T00:00:00Z"
  - id: owner-github-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2027-01-02T00:00:00Z"
  - id: owner-oauth-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2027-01-02T00:00:00Z"
  - id: effect-src
    resource: ../../.repos/effect/packages/effect/src
  - id: kit-src
    resource: ../../packages
  - id: git-command
    resource: ../../packages/git/src/GitCommand.ts
generated:
  by: okfit/claude-code
  at: 2027-01-02T19:52:28Z
x-okfit-integrity:
  generated:
    body: eed7ef5b71a9c314
  verified:
    by: human:spencer
    at: 2027-01-02T20:43:33Z
    content: 114c373af01f3d65
    resources:
      '../../packages/git/src/GitCommand.ts': f2be6fd813732f37
verified:
  - by: human:spencer
    at: 2026-12-28T21:58:33Z
  - by: human:spencer
    at: 2026-12-28T23:38:40Z
  - by: human:spencer
    at: 2026-12-29T05:17:39Z
  - by: human:spencer
    at: 2026-12-29T18:43:54Z
  - by: human:spencer
    at: 2026-12-30T16:14:18Z
  - by: human:spencer
    at: 2026-12-31T01:25:51Z
  - by: human:spencer
    at: 2026-12-31T02:18:13Z
  - by: human:spencer
    at: 2026-12-31T23:16:12Z
  - by: human:spencer
    at: 2027-01-01T21:06:08Z
  - by: human:spencer
    at: 2027-01-02T01:23:27Z
  - by: human:spencer
    at: 2027-01-02T02:06:53Z
  - by: human:spencer
    at: 2027-01-02T02:42:40Z
  - by: human:spencer
    at: 2027-01-02T16:26:25Z
  - by: human:spencer
    at: 2027-01-02T20:43:33Z
---

# One name per concept across the kit

## Rule

Name every public member by the tables below. A module is reached as a
namespace, so a function is a bare verb inside it (`AtomicFile.write`,
`Git.layer`), and a module's main class shares its name
(`SemVer.SemVer`).[^owner-ruling] Choose the clearest name, not the one that
keeps a call site unchanged.[^owner-ruling]

This ruleset is stable and conversions follow it. Each choice is listed under
[Choices](#choices) with the form the rules take first and the rejected
alternative second.

Paths in the Effect column are relative to `packages/effect/src` at Effect
4.2.2.[^effect-src] "Affected" counts the public members a rule renames.
[How the counts were made](#how-the-counts-were-made) says how.

### Names that already have several spellings

| Concept | Rule | Spellings it retires | Affected | Effect |
| --- | --- | --- | --- | --- |
| Text to model | `parse` for text, `decode` for unknown values and bytes. The bare name is the `Effect` form, and the `Result` form is `parseResult` or `decodeResult`. A parser whose only miss is absence returns `Option` and one that cannot fail returns the value, both under the bare name with no `Result` twin. The traced `Effect` form of a function that cannot fail is `parseEffect`: the suffix `Effect` on the bare name. In any module, the suffix `Result` is only for a function that returns a `Result`, or an array of them (`Envelope.decodeAllResult`). | `parseSync`; `decode` and `decodeResult` on text (`ActionManifest`); `decode` as an error constructor (`GitHubError`, `GitHubGraphQLError`); `readResult` that returns an `Effect` (`EnvOverride`) | 6 renamed, 9 gain a `Result` twin. `ShellSyntax.parseEffect` and `MarkdownLint.lintEffect` already conform | `SemVer.ts:373` `parse`; `Schema.ts:1741` `decodeUnknownResult`; `Number.ts:742` `parse` as `Option`; `encoding/Ndjson.ts:334` `decode`; `Schema.ts:1540` `decodeUnknownEffect` for the suffix |
| Function that returns a `Result` and has no `Effect` twin | It takes the suffix `Result` all the same: `StableJson.encodeResult`, `GlobPattern.alternativeCountResult`. The suffix says what comes back, not that another form exists. Decided by the owner.[^owner-result-ruling] An instance method takes it too (`SectionDialect.renderResult`, `SectionDocument.reconcileResult`), decided by the owner too.[^owner-leaf-ruling] A blocking function is the one exception: it ends in `Sync` and nothing more ([its row](#names-that-had-no-rule)). The rule will reach methods of packages still to convert, such as `GitConfig.set`, `MarkdownOutline.insertSection` and `PnpmSettings.versioning`. | A bare verb or noun that returns a `Result` | 2 | None cited |
| String codec schema | The constant is `FromString`. | `JsoncFromString`, `YamlFromString`, `TomlFromString`, `MarkdownFromString`, `TsconfigJsonFromString` | 5 (12 already conform) | `chat/ChatThread.ts:119` `FromString` |
| Other codecs | A codec constant is `FromX`, where X is the encoded side: `FromRecord`, `FromValue`, `FromField`. `schema` is only a function that returns a `Config` (`ActionInput.schema`). | `schema` as a record codec (`Manifest`, `Package`, `PackageManifest`, `Person`); `schema` as a decoder builder (`MarkdownFrontmatter`, which becomes `decodeWith`) | 5 (5 `FromX` and `ActionInput.schema` stay) | `cluster/Snowflake.ts:115` `SnowflakeFromBigInt`, for naming the encoded side only: it repeats its module's name, which this ruleset does not; `Config.ts:868` `schema` |
| Structured to model | `make` from fields, `fromX` from another value, named for its source. `empty` stays. In a module with more than one type, `make` builds the main type and `makeX` another one, helpers included (`MemoryFileSystem.makeRecorder`).[^owner-wave-ruling] The same holds where the constructor is an `Effect` value and no function: `Pkce.make` makes the pair, and `Pkce.makeState` a `state`.[^owner-oauth-ruling] New names are in [the list](#new-names-for-each-retired-name). | `of` (17), `assemble` (2), `named` (2), bare nouns in `MemoryFileSystem` (4) | 25 | `SemVer.ts:310` `make`; `SemVer.ts:410` `fromInput`; `Chunk.ts:318` `empty`; `DateTime.ts:788` `makeZoned` |
| Edit entry points | One `XFormat` module holds `format` and `modify` and their variants. | `JsoncFormatter`, `JsoncModifier` (become `JsoncFormat`) | 4, in 2 modules | `SemVerRange.ts:455` `format`. Effect has no edit module |
| Layers | Every member that is a layer, or returns a new one, starts with `layer`. A function that takes a layer and changes it does not. `layer` alone is the default layer, `layerWith` takes options, `layerFromX` names its source. A layer that needs a runtime is `layer` in the `/node` entry. A struct field that holds a layer starts with `layer` too (`TestIssuer.layerResolver` and `layerHttpClient` in `jwt`). Decided by the owner on 2026-12-30.[^owner-leaf-ruling] New names are in [the list](#new-names-for-each-retired-name). | `testLayer`, `formatterLayer`, `clientLayer` (2), `appClientLayer`, `cachedClientLayer`, `localExecLayer`, `resolverLayer`, `layerLive` (9 in all); layers with no `layer` in the name (9); `layerFrom` with no source (8) | 26 | `Path.ts:931` `layer`; `cluster/SqlRunnerStorage.ts:1023` `layerWith`; `observability/Otlp.ts:147` `layerFromConfig`. The `/node` clause is the owner's layout decision:[^owner-ruling] the vendored Effect source holds no runtime package to cite |
| No-op, stub and in-memory services | `layerNoop` does nothing and is safe in production. `layerTest` takes overrides and is for tests. `layerMemory` works, in memory. The bare service value is `noop`, or `makeNoop` and `makeTest` when a function builds it. A double that returns a handle with its log is `makeRecording`. | `noop` as a layer (4), `layerNone` (3), `none` as a service (1), `Default` in `@effected/npm` (1), `recording` (7) | 16 | `cluster/MessageStorage.ts:1392` `layerNoop`; `graphql/GraphQLClient.ts:892` `layerTest` and `:841` `makeTest`; `persistence/KeyValueStore.ts:376` `layerMemory`; `FileSystem.ts:728` `makeNoop`; `cluster/MessageStorage.ts:997` `noop`, a service value |
| Disk read | `read` takes the path of the very thing it reads. `load` takes a root, a start directory or options, and works out which files to read. The suffix `Option` marks the twin of a reader that fails on a missing file; a reader for which a missing file is normal returns `Option` under the bare name. `AtomicFile.readFileStringOption` keeps its name: it wraps core's `readFileString` and returns `Option.none()` for a missing file, and it is not the `Option` twin of `readText`, which keeps a byte order mark and fails on invalid bytes. | `load` of one given path (`TsconfigLoader`, `TsconfigLoaderSync`, `LayerPolicy`); `resolve` that finds and reads (`MarkdownlintConfigFile`); `read` over a value in hand (`PnpmPackageMap.read` and `readResult` become `decodeLenient` and `decodeResult`, `PnpmSettingsCatalog.read` becomes `get`); `read` from a root, in `@effected/changesets` (9): `ChangesetConfig.read`, `Ledger.read`, `PreState.read`, `PendingChangesets.read`, `readSettled`, `readSync` and `readSettledSync`, `ReleasePlan.read` and `readWithContext`, each with `load` in place of `read` | 16 | `FileSystem.ts:321` `readFileString` takes a path; `Schema.ts:1707` `decodeOption`. Effect has no public `load` in this sense |
| Lint entry | See [the lint verb](#names-that-had-no-rule). | `run` on a lint or check module | 4 | see below |
| Errors | Every error class ends in `Error`, and its tag equals its class name. | `XFailed` (8), `XFailure` (4), bare nouns such as `Cancelled` and `S3NotFound` (27). `XFailure` becomes `XError`; every other one gains the suffix (`S3NotFoundError`, `BuildFailedError`). No new name is taken | 39 of 369, all public. One is in the private `testing` package. 3 internal classes of `commands` broke the pattern too and now follow it (`ChildSignaledError`, `OutputTooLargeError`, `DeadlineExceededError`) | `sql/SqlError.ts:424` `SqlError`; `crypto/CryptoError.ts:202` `CryptoError` |

### Names that had no rule

| Concept | Recommended | Affected | Effect |
| --- | --- | --- | --- |
| Throwing twin of a `Result` function | Suffix `Unsafe`: `parseResult` and `parseUnsafe`. No other public name ends in `Unsafe`. | 3. `CacheKey.of` is a throwing twin today and becomes `fromSegmentsUnsafe`, beside `fromSegments`. A throwing twin takes the same parameters as the `Result` form, so `fromSegmentsUnsafe` takes one array, not the rest arguments of `of`. `TerminalText.isUnsafe` and `replaceUnsafe` do not throw and become `isUnsafeCodePoint` and `replaceUnsafeCodePoints` | `SemVer.ts:384` `parseUnsafe`; `ByteSize.ts:252` `fromStringUnsafe` |
| String codec constant and factory | Constant `FromString`, with default options. One factory for each text shape a module reads: `schemaFromString` for one document, and `schemaAllFromString` for a text that holds several (`Yaml` only). In a module that decodes to any value (`Jsonc`, `Toml`, `Yaml`) a factory takes the target schema first, and `Schema.Unknown` is the target for the undecoded value. In a module with one fixed result (`Markdown`, `YamlDocument`) it takes only options. A factory has an options parameter only where the parser has options, which `Toml` does not. | 5 constants and 10 factories, listed in [the list](#new-names-for-each-retired-name) | `chat/ChatThread.ts:119` `FromString`; `http/HttpIncomingMessage.ts:80` `schemaBodyJson`, a function that takes a schema and starts with `schema` |
| Lint entry verb | `lint` for a rule run over a document that returns findings. `check` for one fixed policy over a model. | 4: `CommitRules.run` and `YamlLint.run` become `lint`, `PeerCheck.run` and `DuplicateCheck.run` become `check` | `ui/testing/Story.ts:632` `check`. Effect has no lint verb, and its `run` executes a program (`Stream.ts:11195`) |
| View in a terminal region | `mount` starts a view in a terminal region, and closing its scope unmounts it. No public function, constant, type or module is named with the word `live` or `Live`, because it reads as a layer. Decided by the owner.[^owner-mount-ruling] | 8: 3 functions and 5 types, all in `@effected/cli-kit`. `layerLive` is counted under Layers | `ui/Renderer.ts:1056` `mount`, which needs a `Scope` |
| Module constant | A constant that is a literal string or number is written in capitals, without its module's prefix: `BundleManifest.FILENAME`, `BundleManifest.SPEC`. Nothing else takes capitals. Decided by the owner.[^owner-wave-ruling] One constant is exempt: `PosixPath.sep` in `walker` stays in lower case, because it mirrors core's `Path.sep`. Approved by the owner.[^owner-sync-ruling] | Not counted | `Path.ts:99` `sep` |
| Blocking function that returns a `Result` | It keeps the suffix `Sync` and takes no `Result` suffix: `Confine.realSync`, `DescendSync.descendSync`, `PrebuiltBinary.resolveSync`, `RunOnce.runSync`. Decided by the owner.[^owner-sync-ruling] A member with no `Sync` in its own name takes `Result` as any other does, even where its module's name ends in `Sync`: `ToolDiscoverySync`'s method is `resolveResult`. | 0, because nothing is renamed | None cited |
| Function named like its module | It keeps the name when the module is that operation: `Descend.descend` in `walker`, and `StructWithAdditional.StructWithAdditional` in `schemastore`, which is a type too. When the module is better named for the thing the function works on, rename both, and the function is a bare verb: `annotateEncodedKey` became `EncodedKey.annotate`. Approved by the owner.[^owner-sync-ruling] | 1 | None cited |
| Function whose module's name states its qualifier | It drops the qualifier: `confineByRegion` is `ConfineByRegion.confine`, and its blocking twin is `ConfineByRegion.confineSync`. Its span name and the prefix of its defect messages do not follow. Decided by the owner.[^owner-short-name-ruling] | 2 | None cited |
| Class with a private constructor whose statics become module exports | It may become an exported interface of the same name, and `make` answers a plain object. The name is then a type and no key of its module. The owner decided this for two classes of `oauth`, `OAuthClient.OAuthClient` and `Session.Session`.[^owner-oauth-ruling] `TestAuthServer` in the same package stays a class. Propose another case to the owner, where nothing tests `instanceof` and callers copy the value with a spread. | 2 | None cited |
| Service keys and data tags | The key string of a service, and the `_tag` of a value that is not an error, are frozen: they do not follow a renamed module or class. An error class's `_tag` still equals its class name and moves with it. Decided by the owner.[^owner-wave-ruling] | 0, because nothing is renamed | None cited |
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

A boolean parameter moves into an options object, as a named field. There is
no exception for a function whose only parameter is a boolean:
`lfsInstall(true)` becomes `lfsInstall({ local: true })`.

The counted case is `GitCommand`: 38 of its statics take at least one boolean
positional, and `push` takes four.[^git-command] So
`push(remote, refspec, force, ...)` becomes
`push(remote, refspec, { force: true })`. Another 14 public functions outside
`GitCommand` take one. Effect's shape is
`FileSystem.remove(path, { recursive, force })` (`FileSystem.ts:341`).

### New names for each retired name

The new name is written as the namespace a caller reaches it through. A name
missing here follows from its row in the tables.

| Today | New name |
| --- | --- |
| `SemVer.of`, `License.of`, `LicenseException.of`, `InTotoStatement.of`, `JwtError.of`, `WebhookVerificationError.of` | `make` in the same module |
| `MemoryFileSystem.recorder`, `gate`, `marker`, `interleave` | `makeRecorder`, `makeGate`, `makeMarker`, `makeInterleave` in the same module |
| `RepoRef.of` | `Repo.makeRef` |
| `GitHubAppError.of` | none: it was internal, and is now a `makeError` private to the `GitHubApp` module, not exported |
| `CacheKey.of` | `CacheKey.fromSegmentsUnsafe(segments)`, which takes one array as `fromSegments` does |
| `MarkdownOutline.of`, `MarkdownProse.of`, `NtiaReport.of` | `fromDocument` in the same module |
| `PositionMapping.of` | `PositionMapping.fromSource` |
| `BuiltDeclarations.of` | `BuiltDeclarations.fromFiles` |
| `Fingerprint.of`, `ErrorText.of` | `fromUnknown` in the same module, as `ConfigProvider.fromUnknown` |
| `SchemastoreVersion.of` | `SchemastoreVersion.get`, because it is a lookup that returns `Option` |
| `ReleasePlan.assemble`, `CatalogEntry.assemble` | `make` in the same module |
| `Tool.named` | `Tool.make` |
| `Token.named` | `Token.fromColor` |
| `CliColor.formatterLayer` | `CliColor.layerFormatter` |
| `ConfigFile.testLayer` | `ConfigFile.layerTest` |
| `GitHubApp.clientLayer`, `appClientLayer`, `cachedClientLayer` | `GitHubApp.layerClient`, `layerAppClient`, `layerCachedClient` |
| `GitHubToken.clientLayer` | `GitHubToken.layerClient` |
| `ConfigDependencyHooks.layerLive` | `ConfigDependencyHooks.layerInProcess` |
| `Workspaces.localExecLayer` | `Workspaces.layerLocalExec` |
| `Workspaces.resolvers`, `resolverLayer` | `Workspaces.layerResolvers`, `layerResolversWith` |
| `WorkspaceCatalogs.catalogResolver` | `WorkspaceCatalogs.layerCatalogResolver` |
| `WorkspaceDiscovery.workspaceResolver` | `WorkspaceDiscovery.layerWorkspaceResolver` |
| `Store.sqlClient` | `Store.layerSqlClient` |
| `CliPrompt.gateTerminal`, `gateWizard` | `CliPrompt.layerGateTerminal`, `layerGateWizard` |
| `CliTheme.promptTheme` | `CliTheme.layerPromptTheme` |
| `GitHubAuth.anonymous`, `token` in `@effected/runtimes` | `GitHubAuth.layerAnonymous`, `GitHubAuth.layerToken` |
| `RegistryVersions.layerFrom` | `RegistryVersions.layerFromNpmConfig` |
| `ProcessLiveness.layerFrom` | `RunOnce.layerLiveness` |
| `CurrentRuntimeEnv.layerFrom` | `RuntimeEnv.layerFromEnv` |
| `ActionEnvironment.layerFrom` | `ActionEnvironment.layerFromEnv` |
| `DryRun.layerFrom(enabled)` | `DryRun.layerWith({ enabled })` |
| `ImageBackend.layerFrom` | `ImageBackend.layerFromService` |
| `ConfigDependencyHooks.layerFrom` | `ConfigDependencyHooks.layerFromPnpmfiles` |
| `Xdg.layerFrom` | `Xdg.layerFromPaths` |
| `noop` and `layerNone` as layers | `layerNoop` in the same module |
| `PublishabilityDetector.none` | `noop` in the same module |
| `Default` in `@effected/npm` | `Resolvers.layerNoop`, in a new `Resolvers` module |
| `recording` | `makeRecording` in the same module |
| `Jsonc.fromString(options?)`, `Yaml.fromString(options?)` | removed: `FromString`, or `schemaFromString(Schema.Unknown, options)` when options are given |
| `Toml.fromString()` | removed: `Toml.FromString`, because it takes no options |
| `Jsonc.schema`, `Yaml.schema` | `schemaFromString(target, options?)` in the same module |
| `Toml.schema` | `Toml.schemaFromString(target)` |
| `Yaml.allFromString` | `Yaml.schemaAllFromString(target, options?)`, where the target is the schema of one document |
| `Markdown.fromString` | `Markdown.schemaFromString(options?)` |
| `YamlDocument.schema` | `YamlDocument.schemaFromString(options?)`, and a `FromString` constant beside it |
| `TomlDocument.schema` | `TomlDocument.FromString`, because it takes no options |
| `EnvOverride.readResult` | `EnvOverride.readOutcome`, because it returns an `Effect` of what happened: the accepted or the rejected value |
| `CliUi.live`, `CliUi.liveDetached` | `CliUi.mount`, `CliUi.mountDetached` |
| `CliUiTest.live` | `CliUiTest.mount` |
| Types `LiveHandle`, `LiveOptions` | `MountHandle`, `MountOptions` |
| Types `DetachedLive`, `DetachedLiveOptions` | `DetachedMount`, `DetachedMountOptions` |
| Type `CliUiTestLive` | `CliUiTestMount` |
| Module file `ui/CliUiLive` | `ui/CliUiMount` |
| `GitHubError.decode` | `GitHubError.decodeFailed`, beside `notFound` and `rejected` |
| `GitHubGraphQLError.refused`, `.decode`, `.fromThrowable` | `GraphQL.errorRefused`, `GraphQL.errorDecodeFailed`, `GraphQL.errorFromThrowable`: each builds the error, which is not the module's main value[^owner-github-ruling] |
| `GitHubClient.layerFixture` | `GitHubFixtures.layer`, in `@effected/github/testing`[^owner-github-ruling] |
| `CheckRunOutput.NOTICE` | `CheckRun.TRUNCATION_NOTICE`[^owner-github-ruling] |
| `BranchRulesSummary.fromRules` | `Ruleset.summaryFromRules`[^owner-github-ruling] |
| `BotIdentity.forApp` | `BotIdentity.fromApp` |
| `RetryPolicy.default` | `RetryPolicy.standard` |
| `repositoryPatch` and the `RangeError` it threw | `RepositoryPatch.makeUnsafe`, beside `makeResult`, both with `RepositoryPatch.RepositoryPatchError`[^owner-github-ruling] |
| Types `SecretInfo`, `VariableInfo` | `RepositorySecret.Info`, `RepositoryVariable.Info`[^owner-github-ruling] |
| Types `RepositorySettings`, `RepositoryVisibility` | `GitHubRepository.Settings`, `GitHubRepository.Visibility`[^owner-github-ruling] |
| Type `IssueKeywordFamily` | `IssueReferences.KeywordFamily`[^owner-github-ruling] |
| The unnamed types of a release's patch and of an uploaded asset | `GitHubRelease.Patch`, `GitHubRelease.AssetInput`[^owner-github-ruling] |
| `Pkce.state` | `Pkce.makeState`, beside `Pkce.make`[^owner-oauth-ruling] |
| `TokenSet.Stored`, the codec | `TokenSet.FromStored`, named for its encoded side[^owner-oauth-ruling] |
| Type `StoredTokenSet` | `TokenSet.Stored`, which was the codec's name[^owner-oauth-ruling] |
| Type `OAuthEndpoints` | `OAuthMetadata.Endpoints`[^owner-oauth-ruling] |
| Type `LoopbackListener` | `LoopbackCallback.Listener`[^owner-oauth-ruling] |
| The unnamed type that `Pkce.make` answers | `Pkce.Pair`[^owner-oauth-ruling] |
| `session.refused(token)` | `session.replaceToken(token)`, because the method answers another token[^owner-oauth-ruling] |
| The field `error` of `OAuthRequestFailedError` and `CallbackError` | `code`, because it holds an OAuth error code[^owner-oauth-ruling] |

## Choices

Each entry is the recommendation, which the rules follow, then the rejected
alternative.

- **Text to model.**
  - Recommended: `parse` is the `Effect` form and `parseResult` the `Result`
    form, because the kit traces public operations and
    [the sync form is already named](../decisions/sync-form-named-result.md).
  - Rejected: bare `parse` returning `Result`, as Effect's own text modules do,
    because every traced twin would then need a new suffix.
- **`Result` function with no `Effect` twin.** Decided by the owner on
  2026-12-29.[^owner-result-ruling]
  - Decided: the suffix `Result`, because a bare name reads as the `Effect`
    form or as a plain value, and the caller has to unwrap this one.
  - Decided on 2026-12-30: an instance method takes it as a function
    does.[^owner-leaf-ruling]
  - Rejected: the bare name, because it would change if the function gained an
    `Effect` form.
- **Blocking function that returns a `Result`.** Decided by the owner on
  2027-01-01.[^owner-sync-ruling]
  - Decided: `Sync` alone. It already sets the function apart from its `Effect`
    twin, and it says that the call blocks.
  - Rejected: both suffixes, as in `Confine.realSyncResult`.
- **Function named like its module.** Approved by the owner on
  2027-01-01.[^owner-sync-ruling]
  - Recommended: keep the name where the module is the operation, because no
    shorter verb says what `Descend.descend` does.
  - Rejected: rename every such function, because the new verb would be a second
    word for the same operation.
- **Function whose module's name states its qualifier.** Decided by the owner on
  2027-01-02.[^owner-short-name-ruling]
  - Decided: `ConfineByRegion.confine`, because the module's name already says by
    region.
  - Rejected: `ConfineByRegion.confineByRegion`, because it says so twice.
- **Class with a private constructor whose statics become module exports.**
  Decided by the owner on 2027-01-02 for `OAuthClient` and `Session` of
  `oauth`.[^owner-oauth-ruling] Another case is proposed to the owner.
  - Decided: an interface. A caller wraps the value as `{ ...client, refresh }`,
    which was never an instance of the class, and no constructor is published.
  - Rejected: a class with a public constructor marked "use `make`", because its
    only gain is an `instanceof` that the spread does not pass.
- **`Effect` form of a parser that cannot fail.**
  - Recommended: `parseEffect`, because the bare name is already the plain
    value and the suffix names what differs.
  - Rejected: no `Effect` form, because the caller would lose the span.
- **String codec constant.**
  - Recommended: `FromString`, because the namespace already says whose.
  - Rejected: `YamlFromString`, because `Yaml.YamlFromString` says it twice.
- **String codec factory.**
  - Recommended: `schemaFromString`, because the name says it returns a schema.
    One factory for each text shape, because two factories for the same shape
    with different first arguments could be told apart only by reading the
    call.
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
- **Secondary constructors.** Decided by the owner on
  2026-12-28.[^owner-wave-ruling]
  - Decided: `makeRecorder` and the other three, because the `makeX` rule already
    covers a function that builds something other than the main type.
  - Rejected: keep the bare noun `recorder`, because it does not say that each
    call builds a new one.
- **Edit entry points.**
  - Recommended: `JsoncFormat`, because the yaml, toml, markdown and
    package-json packages already have one `XFormat` module.
  - Rejected: split every package into a formatter and a modifier, because
    both return the same edits.
- **Layers.**
  - Recommended: `layer` as a prefix on every layer, and `layerInProcess` for
    `ConfigDependencyHooks.layerLive`, because its twin is `layerSubprocess`.
  - Rejected: `XLayer` and `layerLive`, because they do not sort or complete
    beside `layer`, and every layer that is not a double is live.
- **No-op, stub and in-memory services.**
  - Recommended: `layerNoop`, `layerTest`, `layerMemory` and `makeRecording`,
    because each says how the service behaves. Effect has no precedent for
    `makeRecording`, and its `FileSystem.layerNoop` (`FileSystem.ts:864`) takes
    overrides, which is `layerTest` here.
  - Rejected: `noop` for a layer, `layerNone` and `recording`, because they do
    not say whether the value is a layer, a service or a handle.
- **Disk read.**
  - Recommended: `read` for a given path and `load` for everything else,
    because the parameter alone decides the name and the caller learns whether
    the kit picks the files.
  - Rejected: `read` also for a fixed file under a given root, as
    `ChangesetConfig.read` does today, because the path is then the kit's
    choice and the line between a fixed place and a search is hard to hold.
  - Rejected: `load` for anything that also decodes, because `ConfigFile.read`
    and `ActionManifest.read` decode too.
- **Throwing twin.**
  - Recommended: `Unsafe`, because Effect pairs `parse` with `parseUnsafe`.
  - Rejected: `OrThrow`, because Effect keeps it for unwrapping a value
    (`Result.ts:1236` `getOrThrow`).
  - Also recommended: keep the suffix for this one meaning, which renames the
    two `TerminalText` members. Rejected: allow `isUnsafe`, because a reader
    then has to check whether each `Unsafe` throws.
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
  - Decided by the owner on 2026-12-30: the rewrite renames error classes for
    consistency, their tags included.[^owner-leaf-ruling]
- **View in a terminal region.** Decided by the owner on
  2026-12-28.[^owner-mount-ruling]
  - Decided: `mount`, because the view is mounted in a scope and unmounted when
    the scope closes.
  - Rejected: `region`, because it names the place and not the action.
  - Rejected: keep `live`, because `CliUi.live` beside `CliUi.layer` reads as a
    layer in the Effect v3 style.
- **Module constants.** Decided by the owner on 2026-12-28.[^owner-wave-ruling]
  - Decided: capitals for a literal string or number, with no module prefix,
    because the namespace already says whose it is.
  - Rejected: capitals for any other constant, because a schema, a layer or a
    service value is named by its own row.
- **Service keys and data tags.** Decided by the owner on
  2026-12-28.[^owner-wave-ruling]
  - Decided: frozen, because a change breaks at run time, with no type error,
    where two copies of a package meet.
  - Rejected: follow the renamed module or class, for the same reason. An error's
    tag does follow, because it must equal the class name.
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
- **Module prefixes.**
  - Recommended: a type drops the prefix and an error class keeps it.
  - Rejected: keep every prefix, because `Hash.HashInput` says it twice and the
    function rule already drops it.
  - Decided by the owner on 2027-01-02, for a named list of types in `walker`,
    `commands` and `schemastore`: each drops its module's words, so several
    modules have a `Finding`.[^owner-short-name-ruling]
- **Boolean positionals.**
  - Recommended: an options object, because the call site names each flag.
  - Rejected: keep a single trailing boolean, because the next flag then
    breaks the signature or adds a second one.
  - Also rejected: exempt a function whose only parameter is a boolean, as
    Effect's `Latch.makeUnsafe(open)` does (`Latch.ts:164`), because
    `lfsInstall(true)` is the unreadable call this rule exists to prevent.

## Module prefixes on types and errors

Inside a namespace:[^owner-prefix-ruling]

- A type or schema drops its module prefix: `Hash.HashInput` becomes
  `MessageDigest.Input`. Effect's `SemVer.Components` (`SemVer.ts:241`) and
  `ByteSize.FormatOptions` (`ByteSize.ts:132`) have none.
- A schema class that is a module's secondary shape is such a schema, so it
  drops the prefix: `S3Object.Head`, `S3Object.PutResult` and
  `S3ListPage.ObjectSummary`, as `Section.Id`, `SqlCache.Entry` and
  `Store.MigrationStatus` do. So do the tagged variants of a union:
  `DriftDecision.Apply`, `DriftDecision.Unchanged` and
  `DriftDecision.Detected`. The one family of classes that keeps the prefix is a
  module's main vocabulary, the node classes below. Decided by the owner on
  2026-12-30.[^owner-leaf-ruling]
- A plain type or a finding class may drop its module's words where they stand
  inside the name, not only the whole module name at its start. The owner decided
  this name by name, and the list is closed: `SchemaValidator.Finding`,
  `InstanceValidator.Finding` and `SchemaPipeline.Finding`,
  `ToolDiscovery.ResolutionFailure` and `ToolDiscoverySync.ResolutionFailure`,
  `PrebuiltBinary.Host` and `.Target`, `HostedSchema.GitHubInput` and
  `.CustomInput`, `DriftPolicy.Preset` and `.Tolerance`. A word that is not the
  module's stays when it says something: `CatalogEntry.LintFinding` is a finding
  of the entry's lint, and `SchemaPipeline.DriftEnforcement` is about drift, which
  is not the pipeline's word. A renamed schema class keeps its string identifier,
  so `SchemaValidator.Finding` is still `"ValidationFinding"`. Decided by the owner
  on 2027-01-02.[^owner-short-name-ruling] `DriftPolicy.Defaults` is
  named for the value it shapes, not `Options`, which stays for an operation's
  options. Names the decision did not list keep
  theirs until the owner rules on them, and a conversion does not rename one on
  this row alone: `DriftPolicy.OnDrift`, `PrebuiltBinary.ResolvedPrebuilt`,
  `ToolDiscovery.ResolvedTool`, `ConfineByRegion.RegionPath` and
  `ConfineByRegion.RegionEscapeReason`. A new case goes to the owner as a
  proposal.
  The owner approved these in `github` on 2027-01-02:[^owner-github-ruling]
  `CheckRun.Conclusion`, `.ReportedConclusion`, `.ReportedOutput`, `.Conclude` and
  `.GuardedUpdate`, `GitBranch.Outcome`, `GitHubApp.Credentials` and `.Identity`,
  `GitHubIssue.Info`, `.Label` and `.Linked`, `GitHubRelease.Info` and `.Asset`,
  `PullRequest.Upserted`, `GitHubError.ValidationCode` and `.ValidationEntry`,
  and `GitHubUserAuth.Tokens`, `.ExpiringTokens`,
  `.NonExpiringTokens`, `.ExchangeRequest`, `.RefreshRequest` and
  `.RevokeRequest`. The owner kept the long name of `CheckRun.CheckRunRef`,
  `Attestation.AttestationRecord`, `Repo.RepoRef` and
  `TestArtifactServer.TestArtifactRequest`, and `ActionsOidc.testClaims` stays as
  the owner named it.
  The owner approved these in `oauth` on 2027-01-02:[^owner-oauth-ruling]
  `OAuthMetadata.Endpoints`, `Pkce.Pair`, `TokenSet.Stored` and
  `LoopbackCallback.Listener`. The owner kept the names of
  `TestAuthServer.TestAuthRequest`, `.TestAuthGrant` and `.TestAuthBehaviour`,
  of `Session.SignInWithOpenOptions`, and of the function `Pkce.challengeOf`.
- An error class keeps it: `Store.StoreError` stays, as Effect's
  `SemVer.SemVerError` (`SemVer.ts:73`) has one. Its tag equals its class name,
  and a tag must be clear outside the namespace.
- A union alias of errors drops the module prefix. It keeps a prefix where the
  bare name would be `Error` and shadow the global: where the errors share a
  protocol prefix, the union takes that one, as `S3Client.S3Error` does.
  A union of one module's errors keeps the module's prefix for the same
  reason: `JournalFile.JournalFileError`. Decided by the owner on
  2026-12-30.[^owner-leaf-ruling]
- An error raised by one module lives in that module, or in the package's error
  module when it has one: such a package may keep all its error classes there,
  as `jsonl` does. A class several modules raise stays where it is declared, in
  a domain module, or in an error module of its own when the package has one, so
  an error that several modules raise may be a module of its own. Where
  `internal/` constructs it, its class is declared under `src/internal/` and
  re-exported by name, as [the module shape](module-shape.md) says. Decided by
  the owner on 2026-12-30.[^owner-leaf-ruling]
- A type keeps the prefix when the short name is already taken in its module.
- The node classes of a syntax tree are its module's main vocabulary, not
  secondary shapes, and keep the prefix as a family: `YamlNode.YamlMap`,
  `YamlNode.YamlScalar`, `TomlNode.TomlArray`. Four of the 18 short names,
  `Map`, `Array`, `String` and `Boolean`, would shadow a global in their own
  module, and a family in which some members have the prefix is worse than one in
  which all do. The enumerations, plain types and union schemas beside them drop
  it: `YamlNode.ScalarStyle`, `TomlNode.KeyKind`, `TomlNode.Expression`. The one
  exception is the type that carries the module's own name, as the union
  `YamlNode.YamlNode` does. A family
  whose short names are all free drops it: `TomlDateTime.LocalDate` and its
  three siblings.[^owner-node-ruling]
- The options type of a module's one main operation is `Options`, and that of a
  named operation is `<Operation>Options`. The variants of one operation, such as
  `parse` and `parseResult`, count as one. A type that several operations take is
  `Options` when it configures the module's main operation and the others accept
  the same bag, as `GlobPattern.Options` does. Otherwise it is
  `<Operation>Options` after the operation that defines it: `Range.ParseOptions`,
  which `writtenSets` takes too. It never carries the module's
  prefix.[^owner-options-ruling]
- An options type in a module that has no operation of its own keeps a
  descriptive `<Noun>Options` name: `WebhookRequest.FreshnessOptions`. Decided
  by the owner on 2026-12-30.[^owner-leaf-ruling]
- A service's single operation is the module's main operation, so its options
  type is `Options`: `ImageCache.Options`, `ImageCacheKey.Options`. Decided by
  the owner on 2026-12-30.[^owner-leaf-ruling]

839 public names start with their module's name, and 98 of them are errors.

## Names this ruleset leaves alone

- The field `live` on `Fingerprint.DecideInput` and
  `DriftDecision.Detected` in `@effected/crypto` stays. It is data: the
  fingerprint a resource holds now.
  `ProcessLiveness` stays too, because liveness is a different word.
- `standIn` on `Git`, `CatalogResolver` and `CatalogAssemblyError` is not a
  stub service. It maps an error to a copy that is safe to put on a span.
- `UiKey.named` and `UiKey.char` build the two variants of a tagged union. They
  do not convert a value, so they keep the variant's name.
- `ModuleResolver.load` and `loadOptional` import a module. The disk-read rule
  does not cover them, nor a `read` of an environment variable or saved state.
- `*Sync` stays for functions that do blocking IO, as the
  [sync-primitive policy](sync-primitive-policy.md) says, with no `Result` after
  it.[^owner-sync-ruling]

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
reading each signature. A name that starts with its module's name counts once
even when a schema and a type share it.

[^owner-ruling]: conversation with the repository owner, 2026-12-27: the full
    Effect shape with the shared name, bare verbs inside namespaces, and a
    better developer experience ahead of unchanged call sites.
[^owner-mount-ruling]: conversation with the repository owner, 2026-12-28: the
    `live` functions in `@effected/cli-kit` become `mount`.
[^owner-prefix-ruling]: conversation with the repository owner, 2026-12-28:
    module prefixes on types and errors, and the names of options types.
[^owner-wave-ruling]: conversation with the repository owner, 2026-12-28:
    secondary constructors, module constants, and frozen service keys and tags.
[^owner-result-ruling]: conversation with the repository owner, 2026-12-29: a
    function that returns a `Result` takes the suffix without an `Effect` twin.
[^owner-options-ruling]: conversation with the repository owner, 2026-12-29: the
    name of an options type that several operations share.
[^owner-leaf-ruling]: conversation with the repository owner, 2026-12-30: error
    classes are renamed for consistency with their tags, a union of errors keeps
    a prefix that the bare name would lose to `Error`, and an options type in a
    module with no operation keeps a descriptive name. The `Result` suffix covers
    instance methods, a service's single method is its module's main operation,
    an error's module follows from how many modules raise it, a secondary
    schema class drops its module's prefix, and a struct field that holds a
    layer starts with `layer`.
[^owner-sync-ruling]: conversation with the repository owner, 2027-01-01: a
    blocking function that returns a `Result` keeps `Sync` and takes no `Result`
    suffix. The owner also approved the plan that kept `Descend.descend` and
    `PosixPath.sep` and renamed `annotateEncodedKey`.
[^owner-short-name-ruling]: conversation with the repository owner, 2027-01-02:
    `ConfineByRegion.confine` and `confineSync`, and the short names of the
    types and findings of `commands` and `schemastore`. `Descend.descend` and
    `StructWithAdditional` keep their names.
[^owner-github-ruling]: conversation with the repository owner, 2027-01-02: the
    names of the `github` conversion, its nine proposed names, the short and
    kept names of its name table, and the `error` prefix of the factories in
    `GraphQL`.
[^owner-oauth-ruling]: conversation with the repository owner, 2027-01-02: the
    names of the `oauth` conversion, kept and new, and the two classes of it
    that became interfaces.
[^owner-node-ruling]: conversation with the repository owner, 2026-12-29: node
    classes keep their module's prefix as a family, and the enumerations and
    plain types beside them drop it. The ruling did not name unions: that a
    union drops the prefix too is the reading of it the conversions followed.
[^effect-src]: `.repos/effect/packages/effect/src`, Effect 4.2.2. Each row
    names its file and line.
[^kit-src]: `packages/*/src`.
[^git-command]: `packages/git/src/GitCommand.ts`.
