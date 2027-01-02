# @effected/package-json

## 0.38.2

### Bug Fixes

- `PackageJsonFormat.parseObjectResult`, `formatToString` and the `modify*` statics accept a manifest that starts with a UTF-8 byte order mark, and the text they return keeps it
- `PackageJsonFile.modify` keeps the file's byte order mark, and so do `write` and `writeManifest` with `indent: "preserve"` [#1862][#1862]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.1 | 0.18.2 |
| @effected/jsonc | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/spdx | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/source | dependency | added | — | 0.7.0 |

[#1862][#1862]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.38.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.18.0 | 0.18.1 |
| @effected/jsonc | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/spdx | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.38.0

### Breaking Changes

#### The `Person` schema identifier is now `PackageJsonPerson`

- The class is still exported as `Person`, but its schema identifier changed. As a result:

- A generated JSON Schema names the definition `$defs.PackageJsonPersonEncoded`

- An encode issue reads `Expected PackageJsonPerson`

- `String(person)` prints `PackageJsonPerson({...})`

- **Migration:** update any code or snapshot that matches the old `Person` identifier in those places. [#1833][#1833]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/jsonc | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/spdx | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1833]: https://github.com/spencerbeggs/effected/pull/1833

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.37.0

### Features

- `PackageJsonReadError` has an optional `maxBytes`, set only when `PackageJsonFile.readField` refuses a file larger than that bound. The message names the bound too [#1810][#1810]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

## 0.36.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |

## 0.36.0

### Features

- `PackageJsonFile.readField(path, ["okfit", "profile"], schema, options)` reads one field of a `package.json` nobody has vetted. It reads at most `maxBytes` (1 MiB by default), stays inside `confineTo` when that is given, and decodes only that field. An absent field is `Option.none()`, and no failure quotes the file's text [#1787][#1787]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.35.13

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.15.0 | 0.15.1 |

## 0.35.12

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |

## 0.35.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |

## 0.35.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |

## 0.35.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |

## 0.35.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |

## 0.35.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |

## 0.35.6

### Bug Fixes

- The `Package.resolve` and `resolveMap` spans no longer end holding what a subprocess catalog resolver's child printed. They end with an empty token for the resolved value and `CatalogResolver.standIn` for each failure and defect, so a config dependency's hook replay cannot put its output in the trace. The caller still receives the real package and the real error. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.35.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |

## 0.35.4

### Bug Fixes

- Republished so its `@effected/npm` range floors on the current release, `^0.38.1`. A fresh install of this package beside `@effected/pnpm` now resolves one copy of `@effected/npm` instead of two, which had drawn `effect(duplicatePackage)` warnings. Refs #1653. [#1661][#1661]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.35.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |

## 0.35.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |

## 0.35.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/npm | dependency | updated | 0.37.0 | 0.37.1 |

## 0.35.0

### Breaking Changes

#### Span names carry the `effected.package_json` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.package_json.Module.operation`: `LenientManifest.decode` is now `effected.package_json.LenientManifest.decode`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.package_json.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/jsonc | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/spdx | dependency | updated | 0.21.0 | 0.22.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.34.0

### Breaking Changes

- A failed atomic read or write now keeps `@effected/files`' typed error as the package's own error `cause`: `ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` carry an `AtomicFileWriteError` (or, for `SectionFileError` on a read, an `AtomicFileReadError`) rather than its unwrapped `PlatformError`. Read the platform reason at `cause.cause.reason` instead of `cause.reason`, and the failed step at `cause.operation`. A parent directory the package creates itself still fails with the bare `PlatformError` as `cause`.
- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/jsonc | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/spdx | dependency | updated | 0.20.0 | 0.21.0 |

## 0.33.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.7.0 | 0.8.0 |

## 0.33.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.6.0 | 0.7.0 |

## 0.33.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.5.0 | 0.6.0 |

## 0.33.0

### Features

- `PackageJsonFile`'s write options accept `confineTo`, a directory the written file must stay inside, applied as `AtomicFile.write` applies it. A refused write fails with `PackageJsonWriteError`, carrying the `PermissionDenied` `PlatformError` as its `cause`.

- Under `confineTo`, missing parent directories are created with `AtomicFile.makeParents`, and the root itself must exist: an absent root fails `NotFound` instead of being created. Without `confineTo`, writes behave as before.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.4.0 | 0.5.0 |

## 0.32.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.3.0 | 0.4.0 |

## 0.32.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |

## 0.32.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.33.0 | 0.34.0 |

## 0.32.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/jsonc | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.32.1 | 0.33.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/spdx | dependency | updated | 0.19.0 | 0.20.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.31.2

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.31.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.31.0 | 0.32.0 |

## 0.31.0

### Features

- `PackageJsonFile` accepts `links: "follow" | "replace"`, forwarded to `AtomicFile.write`. The default is `"follow"`: a write through a symlink updates its target. `"replace"` replaces the link itself [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/files | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/npm | dependency | updated | 0.30.1 | 0.31.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.30.0

### Features

- `PackageFieldEdit` (#1208, #1209) and `PackageJsonFormat.modify*` accept `insertAfter`, which places a new key directly after a named sibling, and `createParents`, which builds missing object ancestors instead of failing. A new `PackageModifyOptions` type names both options.

- Edits follow the `@effected/jsonc` layout fixes: inserted values are indented to their position, CRLF files keep their line endings, and deletes clean up after themselves, so output bytes change for deletes and for callers without `formattingOptions`. [#1239][#1239]

- `PackageJsonFile` writes are atomic through `@effected/files`: a crash leaves the old file or the new one, never a truncated `package.json` (#1234).

- Behaviour a consumer can trip on: the file's directory needs write permission, a read-only target is refused, the file's inode is replaced, and a symlinked target keeps its link and an existing file keeps its mode. [#1237][#1237]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/npm | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/files | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.29.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/spdx | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.28.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/spdx | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.27.0

### Breaking Changes

- `PackageFileTarget.path` and `ExportEntry.path` are percent-decoded, as Node resolves them (`./dist/a%20b.js` gives `a b.js`). Types targets stay as written, because TypeScript does not decode. A raw `?`, `#` or NUL in a target is refused, which is stricter than Node.

### Features

- `PackageExports` transcribes Node's `PACKAGE_EXPORTS_RESOLVE` and `PACKAGE_IMPORTS_RESOLVE`: patterns, null exclusions and array fallbacks. `resolveTypesResult` adds TypeScript's `types` and `types@` conditions, extension substitution and `typesVersions` without `exports`. `entriesResult` and `typesEntriesResult` enumerate exported subpaths (#530).
- `PackageJsonFile.exportedFiles` expands pattern exports against package files, never entering `node_modules` or following a symlink, re-resolving each candidate so null exclusions still decide.
- `Repository.slug` returns the owner and name, counting a bare `owner/name` shorthand as GitHub, as npm does.

### Bug Fixes

- A `*` match is substituted literally, as Node does: a `$&`, `$$`, `` $` `` or `$'` in a request or file name no longer reads as a replacement pattern, and `exportedFiles` no longer drops such files.
- A `main`, `types` or `typesVersions` target with a `..` that stays inside the package (`./lib/../index.js`) resolves to the normalized path, as Node loads it, instead of failing `invalidPackageTarget`. A `..` that climbs out, or any encoded or control-character dot segment, is still refused.

#### Security

- Every `exports` and `imports` target is confined to the package, and substituted targets and bare imports are re-checked, so a pattern match cannot inject a forbidden segment or escape through substitution. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/npm | dependency | updated | 0.27.1 | 0.28.0 |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/spdx | dependency | updated | 0.16.1 | 0.17.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.26.1

### Bug Fixes

- The internal cause-message helper no longer throws when an error's `message` or `cause` getter (or a proxy trap) throws; that node is read as having no message. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/npm | dependency | updated | 0.27.0 | 0.27.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.26.0

### Features

- New public interface type `PackageNameStatics` describes the statics on `PackageName`. The export is now declared with it, so the API docs show real signatures instead of a `typeof` alias. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.2 | 0.27.0 |
| @effected/spdx | dependency | updated | 0.16.0 | 0.16.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.25.2

### Documentation

- The README now compares versions with the `SemVer` instance method `next.version.gt(other)`, since `@effected/semver` removed the `SemVer.gt` static. [#1098][#1098]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.25.1

### Bug Fixes

- `PackageJsonFormat` `invalid-json` messages now carry the full cause-chain detail instead of only the top-level message. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.25.0

### Breaking Changes

#### `PackageJsonModifyError` covers serialization failures

- `PackageJsonModifyError` now also wraps serialization failures. A `bigint`, circular, function or symbol value fails with a `JsoncStringifyError` cause instead of dying. When a navigation failure and a serialization failure both apply, the navigation cause wins.

- The messages of `PackageJsonSyntaxError` (invalid JSON) and `PackageJsonModifyError` now end with the cause's message, so the JSON position is kept. Code that matches the exact message text must be updated.

### Features

- `PackageJsonFormat.parseObjectResult` and `parseObject` turn manifest text into a plain object and report invalid JSON separately from JSON that is not an object.
- `PackageJsonFormat.modifyResult` and `modifyToStringResult` are synchronous twins of `modify` and `modifyToString`, which are now built from them and keep the same spans.
- `PackageManagerRange` and `Dependency.range` accept ranges with whitespace after the operator, following `@effected/semver`. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.24.0 | 0.25.0 |

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/npm | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/spdx | dependency | updated | 0.15.0 | 0.16.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.23.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/npm | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/spdx | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.22.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/npm | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/spdx | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/npm | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/spdx | dependency | updated | 0.12.1 | 0.13.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.20.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/npm | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/spdx | dependency | updated | 0.12.0 | 0.12.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/spdx | dependency | updated | 0.11.0 | 0.12.0 |

## 0.20.0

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
| @effected/jsonc | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/spdx | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.19.1

### Bug Fixes

- JSON Schemas derived from this package's schemas carry their string `pattern` again. Effect's JSON Schema export emits a `Schema.isPattern` check as `pattern` only when its regular expression has the `u` flag, and without it the pattern was dropped silently, leaving a bare `{ "type": "string" }`. Decoding was never affected. Every pattern in the package now has the `u` flag, which does not change what it accepts. [#866][#866]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/semver | dependency | updated | 0.10.0 | 0.10.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

## 0.19.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/npm | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/spdx | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.17.0 | 0.18.0 |

## 0.18.0

### Features

#### Read devEngines.packageManager as a PackageManagerRange

- `PackageManagerRange.fromDevEngine(engine)` and `fromDevEngineResult(engine)` read a `devEngines.packageManager` entry onto the same model as the `packageManager` field. The entry's `version` holds the same `<range>[+<integrity>]` tail, and it is validated the same way. `range` gives the bare value to write back: the operator stays and the integrity goes, so `^12.6.0+sha512.<hex>` becomes `^12.6.0`. An entry with no `version` fails.

- `PackageManagerRange.parse(input)` and `parseResult(input)` parse a `packageManager` string. Every entry point now fails with `InvalidPackageManagerRangeError`, whose `reason` names the part that failed: `"format"`, `"name"`, `"range"` or `"integrity"`. `FromString` decodes through `parseResult` and still reports a `SchemaError`.

- Two renderings are new:

- `bare` renders `<name>@<range>`, without the integrity.

- `toString()` renders the value as it was parsed.

#### Re-anchor a range on a new version

- `PackageManagerRange.withVersion(version)` and `withVersionResult(version)` move a single exact, caret or tilde range onto a new version. They keep the operator and drop the integrity, so `^12.6.0+sha512.<hex>` moved to `12.8.1` gives `^12.8.1`. The new `operator` and `baseVersion` getters return the parts of such a range as an `Option`. A compound range, or a version that isn't pinnable, fails with `reason: "range"`.

- `fromDevEngine` and `fromDevEngineResult` now also take a plain `{ name, version? }` object, the new exported `DevEnginePackageManagerEntry` type, so an entry read straight from `package.json` no longer has to be turned into a `DevEngine` first. [#843][#843]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#843]: https://github.com/spencerbeggs/effected/pull/843

## 0.17.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/npm | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/spdx | dependency | updated | 0.8.0 | 0.9.0 |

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
| @effected/jsonc | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/npm | dependency | updated | 0.14.2 | 0.15.0 |
| @effected/semver | dependency | updated | 0.7.1 | 0.8.0 |
| @effected/spdx | dependency | updated | 0.7.1 | 0.8.0 |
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

## 0.15.1

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/npm | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/spdx | dependency | updated | 0.7.0 | 0.7.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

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
| @effected/jsonc | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/npm | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/semver | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/spdx | dependency | updated | 0.6.0 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.14.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.9.0 | 0.10.0 |

## 0.14.0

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
| @effected/npm | dependency | updated | 0.12.1 | 0.13.0 |
| @effected/semver | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/spdx | dependency | updated | 0.5.0 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.13.0

### Features

#### `Funding` model

- A new `Funding` class models npm's `funding` field. `Funding.FromField`
  always decodes to an array, whichever encoding the manifest used, so a
  caller crediting maintainers never branches on arity; `url` is required.

```ts
import { Funding } from "@effected/package-json";
import { Schema } from "effect";

const entries = await Schema.decodeUnknownPromise(Funding.FromField)("https://example.com/sponsor");
entries[0]?.url; // "https://example.com/sponsor"
```

#### `Repository.directoryUrl`

- `Repository` gains `directoryUrl` — a monorepo member's own subdirectory URL
  on GitHub/GitLab/Bitbucket. Falls back to `browseUrl` when there is no
  `directory`, and returns `Option.none()` for an unrecognized host or a `..`
  escape.

#### `licenseExpressionOf`

- A new `licenseExpressionOf(license: SpdxLicense) => Option<SpdxExpression>`
  turns a branded manifest license into a parsed `@effected/spdx` expression,
  returning `Option.none()` for npm's `UNLICENSED` and `SEE LICENSE IN <file>`
  spellings.

### Bug Fixes

- `Repository` and `Bugs` replayed their remembered object wire unconditionally
  on encode, so an instance edited in place after decoding re-encoded as the
  stale original and the edit was silently discarded. Both now carry
  faithfulness guards matching `Person`'s.

- The **string** branches had the same class of bug, reached through the fields
  the shorthand has no syntax for. A repository decoded from `"effected/kit"`
  that gained a `type`, a `directory` or an unknown key re-encoded as the bare
  string, dropping the addition; `Bugs` did the same for an unknown key. Both now
  fall through to the object form unless the string can still carry the value,
  matching `Person` and `Funding`. The `directory` case is the live one, since
  this release also ships `Repository.directoryUrl` — making a bare-string
  repository into a monorepo member is exactly the edit that was being lost. [#539][#539]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/spdx | dependency | updated | 0.4.0 | 0.5.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#539]: https://github.com/spencerbeggs/effected/pull/539

## 0.12.0

### Features

- Adds `LenientManifest`, a shape-lenient discovery tier for package.json documents, below the existing `PackageManifest` in the tolerance ladder — for sniffing a fetched tarball's manifest or walking a `node_modules` tree, where the document is other people's data and one malformed field must not fail the whole read.

- Every field shares its name with the strict `Package` model but is typed as its plain permissive JSON shape (`name`/`version` are any string, dependency maps are plain records). A field present but not even that shape degrades to absence, is preserved verbatim under `rest`, and is reported as a `LenientFieldIssue` on `issues`. Leniency is per-field, not per-syntax — non-JSON text and non-object values still fail typed:

```ts
import { LenientManifest } from "@effected/package-json";
import { Effect } from "effect";

const program = Effect.gen(function* () {
	const sniffed = yield* LenientManifest.decode({ name: "JSONStream", version: "1.0", license: 42 });
	console.log(sniffed.name, sniffed.version); // "JSONStream" "1.0"
	console.log(sniffed.issues); // [{ field: "license", expected: "a string", value: 42 }]
	console.log(sniffed.rest?.license); // 42 — degraded, preserved verbatim
});
```

- `decodeResult`/`parseResult` are the synchronous `Result` primitives; `decode`/`parse` are their `Effect.fn`-spanned forms. An empty `issues` array does not imply the document would pass the strict tiers — re-decode the original input through `PackageManifest.decode` or `Package.decode` when validation is actually needed. [#517][#517]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.7.0 | 0.8.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#517]: https://github.com/spencerbeggs/effected/pull/517

## 0.11.0

### Features

- `resolveEntryPoint` — a new pure, IO-free function answering "which file is this manifest's `"."` entry point?" over a structural `EntryPointManifest` (`{ exports?, main? }`), so a manifest read straight from a tarball resolves with nothing else validated.

```ts
import { resolveEntryPoint } from "@effected/package-json";

resolveEntryPoint({ exports: { import: "./esm.js", require: "./cjs.js" } });
// Result.succeed("./esm.js")

resolveEntryPoint({ exports: { require: "./cjs.js" } }, { conditions: ["require"] });
// Result.succeed("./cjs.js")
```

- It honours all three legal `exports` spellings (string shorthand, subpath map, root conditions), and conditions are checked in caller-supplied order. When `exports` is present but nothing matches the requested conditions, resolution fails typed with `UnresolvedEntryPointError` rather than falling through to `main` — matching Node's own encapsulation rule. `main`, and then the legacy `index.js` default, only apply when `exports` is absent entirely. [#497][#497]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.11.1 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#497]: https://github.com/spencerbeggs/effected/pull/497

## 0.10.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.10.0 | 0.11.0 |

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/spdx | dependency | updated | 0.3.0 | 0.4.0 |

## 0.10.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jsonc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/npm | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/semver | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/spdx | dependency | updated | 0.2.0 | 0.3.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.9.0

### Breaking Changes

- `PackageJsonFileShape` gains three new members — `readManifest`, `writeManifest` and `modify` (see Features below). Any hand-built test double implementing `PackageJsonFileShape` structurally must add them.

### Features

- ### `PackageManifest` — a presence-lenient package.json model
  A new `PackageManifest` class decodes the shapes `Package` rightly rejects: `name` and `version` are optional, and `packageManager` accepts the range spelling (`pnpm@^11.20.0`) via the new `PackageManagerRange` class. Every field that *is* present still decodes through the same typed codecs as `Package` — this is the idiomatic private workspace root (`{ "private": true, "packageManager": "pnpm@11.2.0" }`), not a weaker validator.
  ```ts
  import { PackageManifest } from "@effected/package-json";

  const root = yield* PackageManifest.decode({ private: true, packageManager: "pnpm@^11.20.0" });
  root.isPrivate; // true
  root.packageManager?.isExact; // false — it's a range, not a pin
  ```
  ### `PackageJsonFormat.modify` / `modifyToString`
  A surgical, decode-free field editor over package.json text: applies one `PackageFieldEdit` (a `path` plus a `value`, or `value: undefined` to delete) and preserves every byte outside the edited span — key order, indentation, line endings, trailing newline — which is what keeps a one-field change reviewable in someone else's repository.
  ### `PackageJsonFile.readManifest` / `writeManifest` / `modify`
  The `PackageJsonFile` service grows three matching members: `readManifest`/`writeManifest` read and write through `PackageManifest` instead of the strict `Package`, and `modify` applies a list of `PackageFieldEdit`s to a file on disk in one read/edit/write pass, skipping the write entirely when the result is byte-identical to what was read.
  ````ts
  import { PackageJsonFile } from "@effected/package-json";

  const files = yield* PackageJsonFile;
  yield* files.modify("./package.json", [{ path: ["packageManager"], value: "pnpm@11.2.0" }]);
  ``` [#366](https://github.com/spencerbeggs/effected/pull/366) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/jsonc | dependency | added | — | 0.6.0 | [#366][#366] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#366]: https://github.com/spencerbeggs/effected/pull/366

## 0.8.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `PackageManager`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.8.3 | 0.9.0 |
| @effected/semver | dependency | updated | 0.3.2 | 0.4.0 |
| @effected/spdx | dependency | updated | 0.1.2 | 0.2.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.7.3

### Documentation

- Corrected the README's list of `workspace:` range modifiers, where a find-and-replace had turned `workspace:~` into a second `workspace:^`. The three specifiers are `workspace:*`, `workspace:^` and `workspace:~`. [#268][#268]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.8.1 | 0.8.2 |
| @effected/semver | dependency | updated | 0.3.1 | 0.3.2 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/semver | dependency | updated | 0.3.1 | 0.3.2 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#268]: https://github.com/spencerbeggs/effected/pull/268

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/semver | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/spdx | dependency | updated | 0.1.1 | 0.1.2 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.7.0 | 0.8.0 |

## 0.7.0

### Bug Fixes

- ### `PackageManager.FromString` version parsing is now strict
  `PackageManager`'s `version` field is now `@effected/semver`'s `SemVer.PinnableVersionString` (an exact SemVer 2.0.0 version, no build metadata, no surrounding whitespace), and `integrity` is `@effected/npm`'s `CorepackIntegrityHash` — the same two schemas `@effected/npm`'s `PackageManagerPin` consumes, so the two no longer drift independently.

  This is a deliberate strictening of what `PackageManager.FromString` accepts. Previously-accepted malformed input now fails typed at decode instead of being silently parsed:
  - A leading-zero version component (`pnpm@01.2.3`)
  - A leading-zero or empty prerelease identifier (`1.2.3-01`, `1.2.3-a..b`)
  - A padded version substring (`pnpm@ 10.33.0`) — previously canonicalized by trimming, now a typed failure naming the version component

  This matches corepack's own `semver.valid` check (minus its trim). The generated `.d.ts` is unchanged — a `Schema.check` is erased from the built type — so nothing here is visible at compile time; a manifest that previously round-tripped one of the inputs above will now fail to decode. [#215][#215]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/semver | dependency | updated | 0.2.1 | 0.3.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#215]: https://github.com/spencerbeggs/effected/pull/215

## 0.6.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.5.0 | 0.6.0 |

## 0.6.0

### Features

- Added `Repository` and `Bugs` field classes, plus `homepage`, `maintainers`
  and `keywords` fields on `Package`. `Repository` round-trips both the
  shorthand string form and the object form byte-for-byte, the same wire
  fidelity discipline `Person` already carries.

### Bug Fixes

- Fixed `Person` silently dropping unknown keys on an object-form `author` /
  `contributors` / `maintainers` field. `Person` lacked a `rest` catch-all, so
  `{"name":"Dee","twitter":"@dee"}` re-encoded as `{"name":"Dee"}` on a
  read-then-write round trip; unknown keys are now preserved and flattened back
  on encode. An edited shorthand (e.g. `"Ann <ann@x.dev>"`) now re-emits as a
  shorthand rather than silently upgrading to the object form, unless the edit
  added keys the shorthand grammar cannot express — in which case the object
  form is used so no data is lost. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.4.0 | 0.5.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180

## 0.5.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.3.1 | 0.4.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.3.0 | 0.3.1 |
| @effected/semver | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/spdx | dependency | updated | 0.1.0 | 0.1.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.5.0

### Features

- ### License validation moves to `@effected/spdx`
  `isValidSpdx` and the `License` schema now validate compound SPDX expressions through `@effected/spdx`'s `isValidExpression` instead of the foreign `spdx-expression-parse` runtime dependency, which has been dropped. The `UNLICENSED` and `SEE LICENSE IN` special cases are unchanged, and validation is now a kit-internal boundary — `@effected/package-json` delegates SPDX validity to a sibling package rather than a third-party parser.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/spdx | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.3 | 0.3.0 |

## 0.4.1

### Bug Fixes

- ### Internal @effected edges float patches instead of pinning exact versions
  The kit's internal `@effected/*` dependency edges were declared as `workspace:*`, which the publish transform projects to an exact version pin. That coupled every kit release — a single sibling patch forced a coordinated re-release of every dependent, just to move the pin — and two paths pinning adjacent exact versions could not dedupe in a consumer's tree.

  Every internal `@effected/*` edge, both peer and regular dependency, is now declared `workspace:~`, which projects to a patch-floating `~0.x.y` range. A sibling patch flows into existing releases without a re-release, while a minor bump — the kit's breaking channel on the `0.x` line — still requires the intended coordinated release because `~` holds the minor. Floating the regular-dependency edges as well lets a consumer's paths dedupe onto one sibling copy, which matters where an integrated package surfaces a sibling's types across its API. The `effect` peer, the catalog specifiers, and the `devDependencies` mirrors are unchanged. [#134][#134]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.2 | 0.2.3 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#134]: https://github.com/spencerbeggs/effected/pull/134

## 0.4.0

### Features

- ### Decode-free canonical sort and format: `PackageJsonFormat`
  ```ts
  import { PackageJsonFormat } from "@effected/package-json";

  PackageJsonFormat.sortValue({ version: "1.0.0", name: "p" });
  // => { name: "p", version: "1.0.0" }

  const formatted = PackageJsonFormat.formatToString('{"private": true}');
  ```
  Two new entry points offer the same canonical key ordering as the strict validating path, without decoding into a `Package`: `PackageJsonFormat.sortValue` is value→value, total, and returns its input's own type `T`; `PackageJsonFormat.formatToString` is string→string, returning a `Result<string, PackageJsonSyntaxError>` for hosts that hold raw file text. New `PackageFormatTextOptions` controls indentation, sorting, empty-map stripping and the trailing newline for the text path.

  They are statics on a `PackageJsonFormat` class rather than floating functions, and `formatToString` is the name `@effected/jsonc`, `@effected/yaml` and `@effected/toml` already use for the same bytes→bytes shape, so a consumer who has met one kit formatter has met all four.

  Because nothing is decoded, nothing is normalized: the value path only ever reorders keys — it never adds or removes one, which is what lets `sortValue`'s return type equal its input type. The existing strict `Package.decode` / `Package.toJsonString` path is unchanged.

### Bug Fixes

- ### Object-form `Person` values no longer drop unknown keys
  An object-form `author`, `contributors` or `maintainers` entry silently lost any key it didn't recognize: `{"name":"Dee","twitter":"@dee"}` re-encoded as `{"name":"Dee"}`. This is data loss on any manifest with a non-standard person key, and it is present in the released `0.3.1`.

  `Person` now carries a `rest` catch-all that preserves unrecognized keys verbatim, replaying them — including their original key order — on encode. Also fixed: a string-form author shorthand (`"Name <email>"`) was being rewritten to the object form on a round trip instead of being preserved as a string. [#125][#125]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/semver | dependency | updated | 0.1.1 | 0.2.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/semver | dependency | updated | 0.1.0 | 0.1.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.3.0

### Breaking Changes

- ### Canonical key order re-baselined to `sort-package-json@4.0.0`
  `PackageFormatOptions`'s default sort (`sort: true`, the default) now places top-level keys in `sort-package-json@4.0.0`'s exact order rather than the kit's prior hand-maintained subset. This **changes the emitted bytes** of any `package.json` formatted with the default options — notably `packageManager` now sorts before `engines` / `devEngines`, and `sideEffects` moves after `publisher`, before `type`. `scripts`, `engines` and `bin` are now alphabetized alongside the dependency maps (previously only the dependency maps were sorted). An absent `scripts` key no longer materializes as `"scripts": {}` on encode — it's stripped like the dependency maps.

  Anything that diffs or snapshots formatted `package.json` output — CI checks, golden fixtures — will see a one-time reformat on upgrade. Pass `sort: false` to opt out and preserve prior key ordering.

  Because every `@effected/*` package is pre-`1.0.0` (majors are locked until Effect v4 GA), this ships as a `minor` rather than a `major` — treat it as breaking for compatibility planning regardless of the semver label.

### Features

- ### `PackageIndent` — tab and preserve-source indentation
  `PackageFormatOptions.indent` widens from `number` to `PackageIndent` (`number | "tab" | "preserve"`). `"tab"` indents with real tabs; `"preserve"` reuses the indentation detected from the original source text.
  ```ts
  import type { PackageFormatOptions } from "@effected/package-json";

  const options: PackageFormatOptions = { indent: "preserve" };
  ```
  ### `sourceText` option
  A new `sourceText` option backs `indent: "preserve"`: pass the original file text and its indentation (tabs vs. N spaces, detected from the first indented line) is reused; falls back to two spaces when absent. `PackageJsonFile.write` supplies the existing file's text automatically when `indent: "preserve"` is set without an explicit `sourceText` — reading the file being overwritten before it re-serializes. [#91][#91]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#91]: https://github.com/spencerbeggs/effected/pull/91

## 0.2.0

### Breaking Changes

- ### `Package.resolve` error channel widened
  `Package.resolve` now routes specifier classification through `@effected/npm`'s shared `DependencySpecifier` statics. Its error channel now includes `CatalogAssemblyError` alongside `DependencyResolutionError`, flowing from the widened `CatalogResolver` contract — a `CatalogResolver` whose catalog assembly failed now surfaces that failure typed instead of being swallowed into a resolution-error defect. Code that pattern-matches on `Package.resolve`'s error channel needs to add a case for `CatalogAssemblyError`:
  ```ts
  import { Package } from "@effected/package-json";
  import { Effect } from "effect";

  Package.resolve(pkg).pipe(
  	Effect.catchTags({
  		CatalogAssemblyError: (error) => Effect.logError(`catalog assembly failed: ${error.message}`),
  		DependencyResolutionError: (error) => Effect.logError(`resolution failed: ${error.message}`),
  	}),
  );
  ```

### Features

- ### Alias-form `workspace:` specifiers now resolve correctly
  `Package.resolve` now recognizes pnpm's alias form (`workspace:<name>@<range>`), resolving the **target** package's version rather than the dependency map key's, and projecting to the published `npm:<name>@<range>` alias — matching what pnpm actually publishes. Previously this form was not specially handled and could resolve to an incorrect specifier.
  ### Whitespace-only catalog names now select the default catalog
  A `catalog:` specifier whose name is only whitespace (e.g. `"catalog:  "`) now selects the default catalog, matching pnpm's own trimming behavior, instead of looking up a catalog literally named `"  "`.

### Bug Fixes

- The wire-codec encoder now lets typed fields win over a colliding key in `rest`, so a hand-built `Package` (or `.extend()`ed subclass) whose `rest` smuggles a known field name no longer shadows the typed member on the wire. [#83][#83]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.1.0 | 0.2.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#83]: https://github.com/spencerbeggs/effected/pull/83

## 0.1.0

### Features

- Initial release: package.json parsing, editing, validation and file IO as Effect schemas. `Package` is a `Schema.Class` over the manifest's known fields — `name` is a branded npm name, `version` is a real `SemVer` — with a `rest` catch-all that round-trips every unknown top-level key.
  ### The Package model
  Decode a manifest, edit it immutably, read the computed properties back. Mutation statics are dual, and serialization applies the canonical `sort-package-json` key order:
  ```ts
  import { Package } from "@effected/package-json";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
    const pkg = yield* Package.decode({ name: "@acme/widget", version: "1.0.0", private: true });
    const next = yield* Package.setVersion(pkg, "1.1.0");
    return [next.name, next.version.toString(), next.isScoped, next.isPrivate] as const;
  });

  console.log(Effect.runSync(program));
  // => ["@acme/widget", "1.1.0", true, true]
  ```
  ### File IO with typed failures
  `PackageJsonFile` is the only IO surface — one service, `read` and `write`, over core `FileSystem` / `Path`. `read` fails four distinct ways: `PackageJsonNotFoundError`, `PackageJsonReadError`, `PackageJsonParseError` and `PackageDecodeError`.
  ```ts
  import { PackageJsonFile } from "@effected/package-json";
  import { NodeFileSystem, NodePath } from "@effect/platform-node";
  import { Effect, Layer } from "effect";

  const bumpMinor = Effect.gen(function* () {
    const files = yield* PackageJsonFile;
    const pkg = yield* files.read("./package.json");
    const next = pkg.copyWith({ version: pkg.version.bump.minor() });
    yield* files.write("./package.json", next);
  });

  const PlatformLive = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

  Effect.runPromise(bumpMinor.pipe(Effect.provide(PackageJsonFile.layer), Effect.provide(PlatformLive)));
  ```
  ### Validation and specifier resolution
  `PackageValidator` runs a replaceable rule set and aggregates every failure into one `PackageValidationError`. `Package.resolve` expands `catalog:` and `workspace:` specifiers through the `@effected/npm` resolver contracts as an explicit step `write` never performs for you. Leaf concepts (`PackageName`, `DependencySpecifier`, `Dependency`, `SpdxLicense`, `PackageManager`) are usable on their own. [#81][#81]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/semver | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
