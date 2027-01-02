# @effected/config-file

## 0.47.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/toml | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.47.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/toml | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.47.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/source | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/toml | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.46.0

### Breaking Changes

- Requires `@effected/yaml` 0.35.0 (`peerDependencies`: `^0.35.0`), a breaking release from 0.34.2. A consumer still on 0.34.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/yaml` to 0.35.0 in the same install as this release. [#1810][#1810]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.45.0

### Breaking Changes

- Requires `@effected/walker` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.40.0 in the same install as this release. [#1796][#1796]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1796]: https://github.com/spencerbeggs/effected/pull/1796

## 0.44.0

### Features

- `ConfigResolver.upwardWalk` takes `stopAtMarker`, which stops the walk at the nearest directory that holds an entry such as `.git`, without running git
- When no marker is met the walk still runs to the filesystem root. Set `requireMarker: true` to find nothing instead, and `acceptMarker` to refuse a marker you do not trust [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/toml | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.43.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |

## 0.43.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.43.0

### Features

#### Read one file's part of an overlay load with `ConfigMerge.contributionOf`

- `ConfigMerge.contributionOf(documents, index, decoded)` returns the part of the merged, decoded value that one file supplied. It follows the rules of `ConfigMerge.originOf`: tables are read key by key, every other value is kept whole, and a key no file wrote is left out.

- Pass `sourcePath` when the decode moves keys or computes them, such as a list of the keys it ignored. It maps a path in the decoded value to the raw path it came from, so the entry goes to the file that wrote the key: [#1750][#1750]

```ts
const local = ConfigMerge.contributionOf(documents, 0, decoded, {
  sourcePath: (path) =>
    path[0] !== "ignored" ? path : path.length === 1 ? undefined : ["lint", ...path.slice(1)],
});
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.0 |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.42.0

### Breaking Changes

- Requires `@effected/glob` 0.27.0 (`peerDependencies`: `^0.27.0`), a breaking release from 0.26.1. A consumer still on 0.26.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.27.0 in the same install as this release. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.41.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

## 0.41.0

### Breaking Changes

- Requires `@effected/glob` 0.26.0 (`peerDependencies`: `^0.26.0`), a breaking release from 0.25.0. A consumer still on 0.25.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.26.0 in the same install as this release. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.40.0

### Breaking Changes

#### `ConfigFile.read` spans no longer record `file.path`

- The `effected.config_file.ConfigFile.read` span no longer carries the `file.path` attribute. A filesystem location names the user and the project, and an exporter ships every attribute off the machine.

- **Migration:** a dashboard, alert or trace query that filters or groups on `file.path` for this span must use another dimension, such as the span name. Nothing in your code changes.

#### `EncryptedCodec` keeps decrypted plaintext out of an inner codec's errors

- Security fix. The inner codec of an `EncryptedCodec` parses decrypted plaintext, and its failures quote it: a TOML diagnostic's message names the offending value, a YAML parse error keeps the whole input, and a migration step may fail with the document itself. Every secret in a malformed file reached the error's `cause`, the `ParseFailed` event and any log that inspects the error.

- A `ConfigCodecError` or `ConfigMigrationError` from the inner codec now arrives with its `cause` replaced by `{ _tag: "RedactedCause", kind, diagnostics }`. `kind` names the original failure, and each diagnostic keeps only its `code`, `offset`, `length`, `line` and `character`. `codec`, `operation`, `path`, the migration step's fields, `ConfigCodecError.diagnostic` and the message are unchanged, so a caller still learns which step failed and where. A failure of any other type, from a codec of your own, passes through as it is: keep plaintext out of it yourself.

- The redaction stops at the codec. A file that decrypts and parses but fails its schema still raises a `ConfigValidationError` from `ConfigFile.read`, whose issue can quote a decrypted value: keep that error out of telemetry and logs.

- **Migration:** code that reads the parser's own error out of `cause` of a failure from an `EncryptedCodec`, to show its message or to narrow it to `TomlParseError`, `YamlParseError` or `JsoncParseError`, must read `ConfigCodecError.diagnostic` instead, which keeps the code and the position. The plaintext is no longer available there by design. Plain codecs are untouched.

### Features

#### `ConfigCodecError.diagnostic`

- A parse failure now says where it failed. `ConfigCodecError.diagnostic` is the first positioned diagnostic of the failure as a `SourceDiagnostic` from `@effected/source`, or `Option.none()` when it carries none. It is read from `cause` by shape: the first entry of the `diagnostics` the TOML and YAML codecs' parse errors carry, or of the `errors` the JSONC codec's carries (a JSONC detail has no message, so its `message` is its `code`). The JSON codec reports no position and a stringify failure has no source text, so both answer `none`.

- `offset` and `length` are a range over the text the codec parsed: the file's text for the built-in codecs, the decrypted plaintext under an `EncryptedCodec`, never the envelope on disk.

```ts
import { TomlCodec } from "@effected/config-file/toml";
import { LineIndex } from "@effected/source";
import { Effect, Option } from "effect";

const text = "a = \n";
const program = TomlCodec.parse(text).pipe(
	Effect.catchTag("ConfigCodecError", (error) =>
		Effect.succeed(Option.map(error.diagnostic, (diagnostic) => LineIndex.make(text).spanOf(diagnostic))),
	),
);
```

- A parse failure that carries a position has the message `<codec> parse failed: <code> at <line>:<character>`, counted from 1 as an editor shows it (`toml parse failed: ExpectedValue at 1:5`). It never carries the diagnostic's own message, which can quote the input. A failure with no position keeps the bare `<codec> <operation> failed` [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.36.0 | 0.36.0 |
| @effected/source | dependency | added | — | 0.5.1 |

[#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.39.0

### Breaking Changes

- Requires `@effected/yaml` 0.34.0 (`peerDependencies`: `^0.34.0`), a breaking release from 0.33.0. A consumer still on 0.33.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/yaml` to 0.34.0 in the same install as this release. [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.38.0

### Breaking Changes

- Requires `@effected/walker` 0.36.0 (`peerDependencies`: `^0.36.0`), a breaking release from 0.35.0. A consumer still on 0.35.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.36.0 in the same install as this release. [#1579][#1579]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.37.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.config_file` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.config_file.Module.operation`: `ConfigFile.loadFrom` is now `effected.config_file.ConfigFile.loadFrom`. Span attributes and log annotations move to `effected.config_file.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `ConfigFile.read`'s `path` attribute is now the semantic-convention key `file.path`

- `readAll`'s `paths` list is replaced by a count, `effected.config_file.path_count`

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/toml | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.36.0

### Breaking Changes

- A failed atomic read or write now keeps `@effected/files`' typed error as the package's own error `cause`: `ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` carry an `AtomicFileWriteError` (or, for `SectionFileError` on a read, an `AtomicFileReadError`) rather than its unwrapped `PlatformError`. Read the platform reason at `cause.cause.reason` instead of `cause.reason`, and the failed step at `cause.operation`. A parent directory the package creates itself still fails with the bare `PlatformError` as `cause`.

#### The default `VersionAccess` fails with `ConfigVersionError`

- The default `VersionAccess` used to fail with the global `Error` when a document was not an object or had no version. It now fails with the new exported `ConfigVersionError`, a tagged error whose `reason` is `"not-an-object"` or `"missing-version"`. Messages are unchanged.

- The visible effect is on `ConfigMigrationError`: when its phase is `read-version`, its `cause` is now a `ConfigVersionError`. The `VersionAccess` interface is unchanged, so a custom implementation is unaffected.

- **Migration:** code that checked `cause instanceof Error` for this case still passes, but code that matched on the cause's identity should test for `ConfigVersionError` and branch on `reason`.

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/toml | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.35.0

### Breaking Changes

- Requires `@effected/toml` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/toml` to 0.22.0 in the same install as this release.

### Bug Fixes

- `ConfigValidationError.origins` now pairs index-for-index with the formatted issues; a struct-level check reporting several paths used to yield a single origin

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/toml | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.34.0

### Breaking Changes

#### `ConfigSaveError` gains `ConfigFileReadError`

- `ConfigSaveError` is now `ConfigWriteError | ConfigDefaultPathMissingError | ConfigFileReadError`, so `save` and `update` can fail with a read error. It arises only under `MergeStrategy.overlay` with `saveTarget` `"source"`, where `save` reads every file the chain finds to learn which file each key lives in; a codec parse failure there arrives as the codec's own error. An exhaustive match over the save errors must handle the new member.

#### Merges keep `__proto__`, `constructor` and `prototype` keys

- `ConfigMerge.deep`, `MergeStrategy.layeredMerge` and `MergeStrategy.overlay` now keep an own key named `__proto__`, `constructor` or `prototype` like any other key. Before, they dropped it wherever two documents merged, so a `[checkouts.constructor]` table loaded from one file vanished as soon as a second file merged over it. Every key is still written as an own data property, so neither input can reach `Object.prototype` or replace the result's prototype. `ConfigMerge.originOf` now answers `Some` for a path through such a key, and an overlay `save` writes it back to its own file.

- Migration: code that relied on the drop, for example to strip those keys from untrusted input, must remove them itself. Test for one with `Object.hasOwn`, never `in` or a truthiness check, which find the inherited member. Do not copy a merge result with `Object.assign` or `target[key] = value`: on an ordinary target that runs the `__proto__` setter.

```ts
import { ConfigMerge } from "@effected/config-file";

const merged = ConfigMerge.deep(
  { checkouts: { constructor: { repo: "a/b" } } },
  { checkouts: { other: { repo: "c/d" } } },
) as { checkouts: Record<string, unknown> };
Object.hasOwn(merged.checkouts, "constructor"); // true
```

#### `TomlCodec` refuses a lone surrogate

- With the `@effected/toml` release that refuses a lone UTF-16 surrogate, `TomlCodec.stringify` fails with a `ConfigCodecError` (`operation: "stringify"`) whose `cause` is a `TomlStringifyError` with code `LoneSurrogate`, where it used to write U+FFFD. Every write or encode through `TomlCodec` surfaces it. Remove lone surrogates from untrusted strings before saving.

### Features

#### `MergeStrategy.overlay`

- `MergeStrategy.overlay` deep-merges every source's raw document, higher priority winning, and decodes the result once, so a higher-priority file may be partial. It is the shape for a git-ignored `app.local.toml` beside a committed `app.toml`: the local file can hold one key of a table the committed file declares, which `layeredMerge` rejects because it decodes each file alone. Tables merge key by key; arrays and every other value are atomic.

- Saving under the default `saveTarget` writes each key back to the file it came from, rewriting only the files whose keys changed. Values compare by structure, so a file holding an array (or a TOML date) that the save left alone is not rewritten and keeps its comments. A key no file has yet goes to a file that has its parent table, chosen by `MergeStrategy.overlay({ newKeys })`: `"highest"` (the default) puts it in the highest-priority such file, so a new top-level key lands in the local file; `"lowest"` puts it in the lowest, so the local file only ever holds keys it already overrides. A new key under a table only one file declares goes to that file under either setting. A new `MergeStrategy.decode` field (`"each"` or `"merged"`) says when the pipeline decodes, and `MergeStrategy.newKeys` carries the setting.

#### Name the file a bad value came from

- Under `MergeStrategy.overlay`, `ConfigValidationError.path` is the file of the first issue, and the new `ConfigValidationError.origins` lists one `ConfigIssueOrigin` per issue with its document `path`, the `file` that supplied the value and `missing`, true when no file supplied it (a missing required key, attributed to the highest-priority file).

#### See what each file contributed

- Under `MergeStrategy.overlay`, every `ConfigSource` now carries `document`, the file's own parsed document, beside the merged `value`. `ConfigMerge.originOf(documents, path)` answers which file's value took effect at a path, as `Option<number>` indexing the documents (pass them highest priority first, the order sources arrive in). It is the same function that fills `ConfigValidationError.origins`, so it follows the merge's rules: a key a higher file's scalar or array shadows names no file, a path below an array names the file whose array won, a `__proto__` key in a table only one file holds names that file, and one in a table two files merge names none. Keys are read as own properties only, so an untrusted key never resolves to an inherited member.

```ts
import { ConfigMerge } from "@effected/config-file";

const documents = [{ checkouts: { shared: { access: "read" } } }, { checkouts: { shared: { repo: "a/b" } } }];
ConfigMerge.originOf(documents, ["checkouts", "shared", "repo"]); // Option.some(1)
```

#### `ConfigFile.readAll`

- `ConfigFile.readAll(paths, { schema, codec, strategy })` reads an ordered list of known paths, highest priority first, and combines them under a merge strategy without a service or a layer. It returns `{ value, sources }`. A path that does not exist is skipped; when none exists it fails with `ConfigFileNotFoundError` naming the paths. Under `overlay` a decode failure names the file the bad value came from, as it does through the service. The codec is explicit, as for `ConfigFile.read`, and it needs `Path` beside `FileSystem`.

#### `ConfigResolver.localOverlay`

- `ConfigResolver.localOverlay(resolver, { infix? })` resolves the `*.local.*` sibling of the file `resolver` finds: `/repo/app.toml` gives `/repo/app.local.toml`, when it exists. The sibling is found beside whatever the wrapped resolver found, so a stray local file in a parent directory never overlays the wrong project. Put it ahead of the resolver it wraps. Pass `{ localPath }` instead of `{ infix }` for your own naming rule, a function from the found path to the local path (`/repo/x.cfg` to `/repo/x.cfg.local.toml`); the two options are exclusive, and a relative result is taken against the found file's directory.

```ts
import { ConfigResolver, MergeStrategy } from "@effected/config-file";

const project = ConfigResolver.upwardWalk({ filename: "app.toml" });
const resolvers = [ConfigResolver.localOverlay(project), project];
const strategy = MergeStrategy.overlay<{ readonly port: number }>({ newKeys: "lowest" });
```

### Documentation

- `ConfigValidationError.issue` now says how to report each failure as a path and a message. Narrow it with `SchemaIssue.isIssue` and call core's `SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues`, which returns `{ message, path? }` entries. Under `MergeStrategy.overlay` those entries line up with `origins` for a plain field failure.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/toml | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.33.0 |

## 0.33.0

### Breaking Changes

- Requires `@effected/walker` 0.33.0 (`peerDependencies`: `^0.33.0`), a breaking release from 0.32.0. A consumer still on 0.32.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.33.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.32.0

### Features

- `ConfigFileOptions` accepts `confineTo`, a directory that every file written by `write`, `save` and `update` must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `ConfigFileWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`. Reads are not confined.

- Under `confineTo`, `save` and `update` create missing parent directories with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. Without `confineTo`, writes behave as before.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.4.0 | 0.5.0 |

## 0.31.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.3.0 | 0.4.0 |

## 0.31.0

### Breaking Changes

- Requires `@effected/walker` 0.32.0 (`peerDependencies`: `^0.32.0`), a breaking release from 0.31.0. A consumer still on 0.31.0 cannot install this version beside it, so this release leaves its own version line too.

- Requires `@effected/yaml` 0.31.0 (`peerDependencies`: `^0.31.0`), a breaking release from 0.30.0. A consumer still on 0.30.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.32.0, `@effected/yaml` to 0.31.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.30.0

### Breaking Changes

- Requires `@effected/walker` 0.31.0 (`peerDependencies`: `^0.31.0`), a breaking release from 0.30.0. A consumer still on 0.30.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/walker` to 0.31.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.29.0

### Breaking Changes

- Requires `@effected/glob` 0.23.0 (`peerDependencies`: `^0.23.0`), a breaking release from 0.22.0. A consumer still on 0.22.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.23.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.28.0

### Breaking Changes

- Requires `@effected/glob` 0.22.0 (`peerDependencies`: `^0.22.0`), a breaking release from 0.21.0. A consumer still on 0.21.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/glob` to 0.22.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.27.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.27.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/toml | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.26.0

### Features

- `ConfigFile` accepts `links: "follow" | "replace"`, forwarded to `AtomicFile.write`. The default is `"follow"`: a write through a symlink updates its target. `"replace"` replaces the link itself [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.25.0

### Features

- `ConfigFile` writes are atomic through `@effected/files`: a crash leaves the old file or the new one, never a truncated config (#1234).

- Behaviour a consumer can trip on: the file's directory needs write permission, a read-only target is refused, the file's inode is replaced, and a symlinked target keeps its link and an existing file keeps its mode. [#1237][#1237]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/toml | dependency | updated | 0.19.0 | 0.19.1 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/yaml | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/files | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/jsonc | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/toml | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/yaml | dependency | updated | 0.27.0 | 0.28.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.23.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/jsonc | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/toml | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/yaml | dependency | updated | 0.26.0 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.22.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.22.0 | 0.23.0 |

## 0.22.0

### Breaking Changes

- When `saveTarget` is unset, `save` and `update` now write to the discovered file under a `firstMatch` strategy. Under `layeredMerge` and custom strategies the target is still the default path. To keep the old target under `firstMatch`, pin `saveTarget: "default"`.

### Features

- `saveTarget` (`"source"` or `"default"`): `"source"` writes the highest-priority file the resolver chain found, falling back to `defaultPath` (#1113).
- `ConfigMerge.deep` is public: the pure, synchronous merge `layeredMerge` folds with. Arrays are atomic, an own `undefined` wins, prototype keys are dropped, each object pair merges once (so cyclic and shared inputs return, keeping their cycles and sharing), and a depth cap guards the stack (#1122).
- The top-level merge now admits a null-prototype object and a plain object together, as every nested level already did. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/jsonc | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/toml | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/yaml | dependency | updated | 0.25.1 | 0.26.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.21.0

### Features

- `ConfigResolver.upwardWalk` accepts a `ceiling`, a physical bound compared through `Walker.ascendWithin`, so a repo root read from `Git.repoRoot` bounds the walk even from a symlinked start. It cannot be combined with `stopAt`, whose lexical meaning is unchanged. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/jsonc | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/walker | dependency | updated | 0.20.1 | 0.21.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.20.1

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.20.0 | 0.20.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.20.0

### Breaking Changes

#### Format codecs moved to subpaths

- `JsoncCodec`, `YamlCodec` and `TomlCodec` are no longer exported from the package root. Each now has its own subpath: `@effected/config-file/jsonc`, `@effected/config-file/yaml` and `@effected/config-file/toml`. `JsonCodec` and everything else stay on the root. Closes #274.

- `@effected/jsonc`, `@effected/yaml` and `@effected/toml` are now **optional** peer dependencies. Only the matching subpath loads its engine, and the root never does, so a JSON-only program installs and loads no parser at all.

- **Migration:** change the codec import, and add the engine for each format you read to your own manifest: [#1098][#1098]

```ts
// Before
import { ConfigResolver, YamlCodec } from "@effected/config-file";

// After
import { ConfigResolver } from "@effected/config-file";
import { YamlCodec } from "@effected/config-file/yaml";
```

```bash
pnpm add @effected/yaml   # likewise @effected/jsonc or @effected/toml
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/yaml | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.19.1

### Features

- `ConfigCodec` is now a namespace plus interface, with a new type helper `ConfigCodec.ErrorOf<C>` that extracts a codec's error type. Type-only; nothing is emitted at runtime.

### Refactoring

- The `EncryptedCodec` key memo expires failures immediately and caches successes indefinitely, with no API change. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.24.0 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.19.0

### Breaking Changes

#### Codec errors flow through `ConfigFile`

- The loader is now generic over the codec's error type `CE`, so a decorated codec (for example `EncryptedCodec` or `ConfigMigration`) surfaces its own errors instead of being narrowed to `ConfigCodecError`. `CE` is inferred from the codec and defaults to `ConfigCodecError`.

- `ConfigFileOptions`, `ConfigFileTestOptions`, `ConfigReadOptions` and `ConfigMigrationOptions` take `CE`.

- `ConfigFileShape<A, CE>` and the `ConfigLoadError`, `ConfigReadError`, `ConfigWriteError`, `ConfigEncodeError`, `ConfigSaveError` and `ConfigUpdateError` unions carry `CE` where they carried `ConfigCodecError`.

- `ConfigFile.Service<Self, A, CE = ConfigCodecError>`: a key declared without `CE` rejects a decorated codec at compile time.

- The type parameters of `ConfigFile.layer` are now `<Self, A, I, RR, CE, S>` and those of `testLayer` are `<Self, A, I, CE, S>`. A caller that passed `S` explicitly must update.

- `ConfigMigration.make<CE>` returns `ConfigCodec<CE | ConfigMigrationError>` instead of resetting the error to `ConfigCodecError`.

- `asConfigProvider` and `layerConfigProvider` take `CE`, and their error channel is `ConfigLoadError<CE>`.

#### Behaviour changes (no compile error)

- `EncryptedCodec.parse` trims the envelope and decodes it with core `Base64`. Whitespace inside the envelope and missing padding now fail with `ConfigEncryptionError` phase `encoding`; whitespace around it, including a BOM or NBSP, is still accepted.
- A runtime without `globalThis.crypto` now fails `stringify` with a typed error (phase `encrypt`) when the IV is generated, instead of a `TypeError` defect.
- The `StringifyFailed` event now fires for every codec stringify failure, including `ConfigEncryptionError` and `ConfigMigrationError` from the decorators.

### Bug Fixes

- Security: a base64 decode failure no longer carries the decoder input. `ConfigEncryptionError.cause` is now a plain `Error` named `EncodingError` with only core's message, because core's error stores the whole input and a plaintext file handed to an encrypted codec would have leaked its contents into the typed error and the `ParseFailed` event. Code that checked the cause with `isEncodingError` or read its input no longer matches.
- Workspace-root detection uses a decode that never throws, instead of `JSON.parse`. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/toml | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/yaml | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/jsonc | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/toml | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/walker | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/yaml | dependency | updated | 0.22.0 | 0.23.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.17.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/jsonc | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/toml | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/yaml | dependency | updated | 0.21.0 | 0.22.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.16.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/jsonc | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/toml | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/yaml | dependency | updated | 0.20.0 | 0.21.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.15.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/jsonc | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/toml | dependency | updated | 0.11.2 | 0.12.0 |
| @effected/walker | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/yaml | dependency | updated | 0.19.2 | 0.20.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.14.3

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/jsonc | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/toml | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/walker | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/yaml | dependency | updated | 0.19.1 | 0.19.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.14.2

### Bug Fixes

- `ConfigFile.layer` and `ConfigFile.testLayer` once again infer the config type `A` from the key. Since 0.14.1, a call whose options carried no `A` of their own, such as a bare `MergeStrategy.firstMatch()` strategy, inferred `A` as `unknown`. A correctly shaped `ConfigFile.Service` key then failed with "not assignable to parameter of type `Key<…, ConfigFileShape<unknown>>`". Remove any explicit type arguments you added as a workaround.
- A key whose shape adds members to `ConfigFileShape<A>` is still a compile error. [#935][#935]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#935]: https://github.com/spencerbeggs/effected/pull/935

## 0.14.1

### Bug Fixes

- `ConfigFile.layer` and `ConfigFile.testLayer` now reject a key whose service shape is wider than `ConfigFileShape` at compile time, instead of accepting it silently. Calls that pass the type arguments explicitly keep compiling. [#933][#933]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#933]: https://github.com/spencerbeggs/effected/pull/933

## 0.14.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/jsonc | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/toml | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/walker | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/yaml | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/glob | peerDependency | added | — | 0.9.0 |

- The package now declares its full `@effected` peer closure: every peer required by an `@effected` package it peers on, recursively. These packages were already needed at runtime through those peers; declaring them lets your package manager report a missing one instead of relying on whatever your install happens to contain. [#905][#905]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.13.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.13.0 | 0.14.0 |

## 0.13.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/toml | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/walker | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/yaml | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.12.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/toml | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/walker | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/yaml | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.11.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.10.0 | 0.11.0 |

## 0.11.0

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
| @effected/jsonc | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/toml | dependency | updated | 0.7.1 | 0.8.0 |
| @effected/walker | dependency | updated | 0.9.1 | 0.10.0 |
| @effected/yaml | dependency | updated | 0.15.2 | 0.16.0 |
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

## 0.10.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/toml | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/walker | dependency | updated | 0.9.0 | 0.9.1 |
| @effected/yaml | dependency | updated | 0.15.1 | 0.15.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.10.0

### Breaking Changes

- `ConfigFileNotFoundError` gains `candidates: ReadonlyArray<string>` as a **required** schema field — the paths the resolver chain actually checked on disk, in probe order. Code that constructs the error by hand (a test double, a mock service, a re-raise) must now supply `candidates`, and a payload encoded by an earlier release no longer decodes through the error's schema. One `searched` entry can hide many candidates since `upwardWalk` grew its `filenames`/`subpaths` forms, so "nothing found, here is what I looked for" under-reported the search (#651). The message names the candidate count; the field carries the list.

### Features

- Resolvers gain an optional `resolveProbe` member reporting `ConfigProbe` — the match plus the probed prefix (a short-circuiting walk lists what it checked, not everything it could have). Every built-in derives `resolve`/`resolveMatch` from it through `fromProbe`, so the three cannot drift; a hand-rolled resolver that omits it degrades to contributing no candidates, exactly as it degrades to a bare-path match today. The failure path is now as informative as the success path's `ConfigMatch`. [#733][#733]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#733]: https://github.com/spencerbeggs/effected/pull/733

## 0.9.0

### Features

- `ConfigFileShape.encode(value, options?)` serializes `value` to text without writing it — byte-for-byte what `write` would put on disk, with no event emitted and path-less errors (`ConfigEncodeError = ConfigCodecError | ConfigValidationError`). Useful for a `--dry-run` flag or a "show me the file" preview.
- `write(value, path, options?)` gains the same `options`, so the two share one encoding path and cannot drift.
- New `ConfigEncodeOptions.header`: text prepended verbatim ahead of the serialized document, separated by exactly one newline (a header already ending in `\n` is not given another). The caller owns the header's validity in the target format — `#` for TOML/YAML, `//` for JSONC; JSON has no comment syntax, so a header there yields an unparseable file by construction. The motivating case is a `#:schema` directive at the top of a TOML file.

```ts
import { ConfigFile, TomlCodec } from "@effected/config-file";

const text = yield* config.encode(value, { header: "#:schema https://example.com/config.schema.json" });
```

- `save` and `update` are unchanged.

- Closes #650. [#693][#693]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/yaml | dependency | updated | 0.15.0 | 0.15.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#693]: https://github.com/spencerbeggs/effected/pull/693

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
| @effected/jsonc | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/toml | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/walker | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.14.0 | 0.15.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.9.0 | 0.10.0 |

## 0.7.0

### Features

#### `ConfigResolver.upwardWalk` takes a per-directory candidate list

- `upwardWalk` now accepts `filenames` alongside the existing `filename`: every name in the list is probed at one ancestor directory before the walk ascends, so a "config-dir" convention (`.app.toml`, then `app.toml`, then `.config/app.toml`, all at one level) can be expressed as one resolver instead of chaining several — a chain of separate `upwardWalk` calls exhausts one filename to the filesystem root before starting the next, which cannot express this ordering (#644).

```ts
ConfigResolver.upwardWalk({ filenames: [".app.toml", "app.toml", ".config/app.toml"] });
```

#### `ConfigResolver.resolveMatch` and `ConfigMatch`

- Every built-in resolver now optionally implements `resolveMatch`, reporting *how* a file was found rather than only the path: the anchor directory it resolved against, and the `subpath`/`filename` entry that matched. `ConfigFile.discover` threads the result onto `ConfigSource.match`, so a consumer resolving a project root, or distinguishing which candidate matched in an `upwardWalk` with several names, no longer has to string-match the discovered path's tail. Multiple `upwardWalk` calls in one chain can also each take a distinct `name` so they're distinguishable by resolver name too (#630).

### Bug Fixes

- `ConfigCodecError` gains an optional `path` field, threaded by `ConfigFile`'s read/write pipeline whenever a codec failure is re-raised for a file it resolved — so a discovery pass over several candidates still names the file that failed. `message` deliberately does not include the path: a wrapper that renders its own message almost always names the file too, and a message carrying the path would print it twice (#632). [#654][#654]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/yaml | dependency | updated | 0.13.0 | 0.14.0 |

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
| @effected/jsonc | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/toml | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/walker | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/yaml | dependency | updated | 0.12.0 | 0.13.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.5.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/yaml | dependency | updated | 0.11.0 | 0.12.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.10.0 | 0.11.0 |

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/toml | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/walker | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/yaml | dependency | updated | 0.9.0 | 0.10.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.8.0 | 0.9.0 |

## 0.4.1

### Documentation

- Corrects what a `Schema.StructWithRest` rest does to excess checking. The previous wording — "keys covered by a rest are not excess" — described the outcome but implied the wrong mechanism, and the shape suggests the reverse of the truth.

  Measured against `effect@4.0.0-beta.107`: a rest **switches the excess-property check off for that struct entirely**, not merely for the keys the rest covers. A struct owning an index signature skips the pass, so `{ a, b }` is accepted *and* `b` is preserved even under `onExcessProperty: "error"`. Structs without a rest stay strict independently, which makes strictness a per-level decision rather than a per-key one.

  The practical consequence is unchanged for a schema with a deliberate pass-through section — it still works under `"error"` — but a reader who added a rest to a *top-level* schema expecting to keep strictness elsewhere in it would have lost the check without a signal. [#354][#354]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#354]: https://github.com/spencerbeggs/effected/pull/354

## 0.4.0

### Features

- ### `parseOptions` on config loading, for strict config files
  `ConfigFileOptions`, `ConfigReadOptions` and `AppConfigOptions` each take an optional `parseOptions`, threaded into every schema decode. The field that matters is `onExcessProperty`:
  ```ts
  const ConfigLive = AppConfig.layer(SettingsFile, {
  	filename: "settings.toml",
  	schema: Settings,
  	codec: TomlCodec,
  	parseOptions: { onExcessProperty: "error" },
  });
  ```
  It defaults to core's `"ignore"`, so **nothing changes for existing consumers** — unknown keys are still dropped silently unless you ask otherwise.

  Why it is worth asking for: a loader that silently discards part of a user's file cannot report a typo'd section name, and cannot enforce a field the schema deliberately removed. A user migrating from an older format keeps a removed credential field, is told nothing, and believes a dead token is live. With `"error"` that becomes a `ConfigValidationError` whose issue names the offending path.

  `validate` cannot substitute for it: `validate` runs on the *decoded* value, by which point the excess keys are already gone and there is nothing left to detect.

  Keys covered by a `Schema.StructWithRest` rest are **not** excess, so a schema that deliberately admits a pass-through section — `[settings.*]` and the like — keeps working under `"error"`. [#352][#352]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#352]: https://github.com/spencerbeggs/effected/pull/352

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.7.0 | 0.8.0 |

## 0.3.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.2 | 0.6.0 |
| @effected/toml | dependency | updated | 0.3.2 | 0.4.0 |
| @effected/walker | dependency | updated | 0.3.4 | 0.4.0 |
| @effected/yaml | dependency | updated | 0.6.1 | 0.7.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.1 | 0.5.2 |
| @effected/toml | dependency | updated | 0.3.1 | 0.3.2 |
| @effected/walker | dependency | updated | 0.3.3 | 0.3.4 |
| @effected/yaml | dependency | updated | 0.6.0 | 0.6.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.0

### Features

- Added `ConfigFile.read`, a one-shot read-and-decode over a schema and an
  explicit `ConfigCodec` — for the common case of reading one config file
  without standing up a per-schema service class and its layers.
  ```ts
  import { ConfigFile } from "@effected/config-file";
  import { JsonCodec } from "@effected/config-file";

  const config = ConfigFile.read("./app.json", { schema: AppShape, codec: JsonCodec });
  ```
  The codec is always an explicit argument, never inferred from a file
  extension — this keeps the free-standing-codec tree-shaking guarantee: a
  consumer that only ever passes `JsonCodec` never pulls in the YAML or TOML
  parsing engines. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.3.2 | 0.3.3 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.1.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/yaml | dependency | updated | 0.5.1 | 0.6.0 |

## 0.1.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.5.0 | 0.5.1 |
| @effected/toml | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/walker | dependency | updated | 0.3.1 | 0.3.2 |
| @effected/yaml | dependency | updated | 0.5.0 | 0.5.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.1.7

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.3.0 | 0.3.1 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.1.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.4.0 | 0.5.0 |

## 0.1.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/toml | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/walker | dependency | updated | 0.2.2 | 0.3.0 |
| @effected/yaml | dependency | updated | 0.4.0 | 0.5.0 |

## 0.1.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/toml | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/walker | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/yaml | dependency | updated | 0.3.1 | 0.4.0 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/yaml | dependency | updated | 0.3.0 | 0.3.1 |

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/yaml | dependency | updated | 0.2.0 | 0.3.0 |

## 0.1.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/walker | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/yaml | dependency | updated | 0.1.0 | 0.2.0 |

## 0.1.0

### Features

- Composable config file loading for Effect. Declare a resolver chain — an explicit path, an upward walk from the cwd, the workspace or git root, `/etc` — decode every discovered file through an Effect `Schema`, and combine the results with a merge strategy. JSON, JSONC, YAML and TOML all decode out of the box from a single install. Discovery, reading, parsing, validation and persistence each fail with their own tagged error carrying its cause structurally, so "no config anywhere" is routable separately from "the config I found is broken". Zero external runtime dependencies.
  ### Codec × resolver × strategy
  Declare a schema, mint a service class for it with `ConfigFile.Service`, and build its live layer with `ConfigFile.layer` from a codec, a resolver chain and a merge strategy. Resolvers are consulted in priority order; `MergeStrategy.firstMatch` takes the winner, `MergeStrategy.layeredMerge` deep-merges every source that matched.
  ```ts
  import { ConfigFile, ConfigResolver, JsonCodec, MergeStrategy } from "@effected/config-file";
  import { NodeFileSystem, NodePath } from "@effect/platform-node";
  import { Effect, Layer, Schema } from "effect";

  class AppShape extends Schema.Class<AppShape>("AppShape")({
    port: Schema.Number,
    host: Schema.String,
  }) {}

  class AppConfig extends ConfigFile.Service<AppConfig, AppShape>()("app/Config") {}

  const AppConfigLive = ConfigFile.layer(AppConfig, {
    schema: AppShape,
    codec: JsonCodec,
    resolvers: [ConfigResolver.upwardWalk({ filename: ".apprc" })],
    strategy: MergeStrategy.firstMatch<AppShape>(),
  });

  const program = Effect.gen(function* () {
    const config = yield* AppConfig;
    return yield* config.load;
  });

  const PlatformLive = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

  Effect.runPromise(program.pipe(Effect.provide(AppConfigLive), Effect.provide(PlatformLive))).then(console.log);
  // AppShape { port: 3000, host: "localhost" }
  ```
  `ConfigFile.layer` is a layer-returning function — bind its result to a const and provide that.
  ### Four free-standing codecs, tree-shaken
  The four codecs — `JsonCodec`, `JsoncCodec`, `YamlCodec`, `TomlCodec` — are free-standing named exports, never a namespace object, so importing `TomlCodec` never references the YAML or JSONC bindings and a bundler drops the parsers you do not name. A JSON-only application ships no parser at all. Codecs compose: `EncryptedCodec` wraps any codec with AES-GCM and `ConfigMigration.make` brings parsed content up to the latest version, each *widening* the error channel rather than flattening it.
  ```ts
  import { ConfigMigration, EncryptedCodec, EncryptedCodecKey, JsonCodec } from "@effected/config-file";
  import { Effect } from "effect";

  const migrating = ConfigMigration.make({
    codec: JsonCodec,
    migrations: [
      {
        version: 2,
        name: "add-port",
        up: (raw) => Effect.succeed({ ...(raw as Record<string, unknown>), port: 8080 }),
      },
    ],
  });

  export const secret = EncryptedCodec(migrating, EncryptedCodecKey.fromPassphrase("hunter2", new Uint8Array(16)));
  ```
  ### Tagged errors and a ConfigProvider bridge
  Eight tagged errors (`ConfigFileNotFoundError`, `ConfigValidationError` with the schema issue tree, `ConfigCodecError`, `ConfigMigrationError`, `ConfigEncryptionError` and more) route with `Effect.catchTag`, and per-method unions (`ConfigLoadError`, `ConfigReadError`, …) name exactly what each method can produce. `asConfigProvider` / `layerConfigProvider` expose a loaded, validated document as a v4 `ConfigProvider` layered beneath the ambient one, and `ConfigEvents` is an opt-in `PubSub` that is honestly zero-cost when omitted. [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/toml | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/walker | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/yaml | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
