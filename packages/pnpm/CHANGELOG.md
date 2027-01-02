# @effected/pnpm

## 0.11.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- The workspace file writer keeps a byte order mark with `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |
| @effected/source | dependency | added | — | 0.7.0 |

[#1862][#1862]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.11.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.11.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.10.0

### Breaking Changes

- `VersioningConfig` refuses a lane name pnpm refuses: one that holds anything but letters, digits and hyphens, is all digits, or is empty, such as `alpha.1`, `a_b` or `123`. `PnpmSettings.versioning()` fails with the reason `shape` [#1810][#1810]
- `PnpmSettingConversionFailure.reason` has a new value, `"TargetTooOld"`. It appears only when `convertDeprecated` is given a full version, but a `switch` that covers every reason must handle it

### Features

- `PnpmSettingsCatalog.convertDeprecated` takes a full version (`SemVer`) as well as a major, and leaves a setting as it is when that pnpm does not read its replacement. `warnUnusedOverrides` moves to `overrides.unused` for 12.24.0 and stays for 12.23.0, which would fail on the new form
- `deprecation.successorSince` on a deprecated setting is the first pnpm 12 version that reads its replacement
- `objectFormSince` on a setting that also takes an object is the first pnpm 12 version that reads it: 12.24.0 for `overrides` with `rules` and `catalog` with `entries`, 12.1.0 for `sideEffectsCache` with `read` and `write` [#1812][#1812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

[#1812]: https://github.com/spencerbeggs/effected/pull/1812

## 0.9.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

## 0.9.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |

## 0.9.0

### Breaking Changes

- Requires `@effected/npm` 0.41.0 (`peerDependencies`: `^0.41.0`), a breaking release from 0.40.4. A consumer still on 0.40.4 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.41.0 in the same install as this release. [#1761][#1761]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1761]: https://github.com/spencerbeggs/effected/pull/1761

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.8.0

### Features

#### The settings catalog describes pnpm 13 beside pnpm 12

- `PnpmSettingsCatalog.byMajor[12]` is the existing `entries`, unchanged for a caller that reads only those, and `byMajor[13]` holds the settings pnpm 13 reads, as 13.0.0-alpha.0 reads them. Each entry's `majors` names the majors that read it.

#### Deprecations as data

- `deprecation` on an entry carries pnpm's advice for each major, the setting or key that replaces it, and whether that successor behaves the same. `peerDependencyRules` has a successor that does not.

#### What an updateConfig hook may return

- `hook` on an entry says whether pnpm reads the setting from a hook's return, and in which shape. That shape is not always the file's: a returned `catalog` has its entries ignored, and `catalogs` takes flat maps only.

- `hook.unset` says what a hook receives for a setting nobody set. pnpm fills most defaults in, so a value in the input is not proof that the project chose it. `derivedFrom` names what else changes it: a setting, or the one key of a setting that does, such as `catalog.mode`.

#### Convert deprecated settings

- `PnpmSettingsCatalog.convertDeprecated(settings, major)` moves a document's deprecated settings to their successors where that keeps what pnpm does, and reports the rest with a reason.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";

const { settings, unconverted } = PnpmSettingsCatalog.convertDeprecated({ auditLevel: "high" }, 13);
// settings: { audit: { level: "high" } }
```

- Under `12` the result is for a current pnpm 12. pnpm before 12.24.0 refuses `overrides` with `rules` and `catalog` with `entries`.

#### pnpm 12.30.1

- The catalog is reconciled with pnpm 12.30.1:

- `ghReleaseTools` is a new entry

- `patchedDependencies` takes a `{ rules, unused }` section, and a patch may be `{ path, unused, fixes }`. Its decoded type is now a union, so narrow it before reading a value as a path

- `sideEffectsCache.key`, `skills.gitignore` and `versioning.publishedPrivatePackages` are read

- `skills` is read from the global file and the environment too, and `minimumReleaseAgeExcludePrune` and `trustPolicyExcludePrune` from the environment

### Bug Fixes

- `PnpmWorkspaceFile.write` keeps comments and key order when a map or list moves: a flat `overrides` or catalog into its section, `catalogs.default` to `catalog.entries`, or a list such as `auditConfig.ignoreGhsas` to `audit.ignore`, with items added or removed in the same write. It re-rendered the whole file before, so writing back what `convertDeprecated` returns lost every comment
- `PnpmWorkspaceFile.write` replaces a map that shares no key with its successor in place, where it could re-render the whole file
- `PnpmWorkspaceFile.write` removes the comment above a list's first item with that item when the other items have comments of their own. It was left above the next item before
- `hoistingLimits` accepts `projects`, pnpm's current name for `workspaces` [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |

## 0.7.0

### Breaking Changes

- Requires `@effected/npm` 0.40.0 (`peerDependencies`: `^0.40.0`), a breaking release from 0.39.0. A consumer still on 0.39.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.40.0 in the same install as this release. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.6.0

### Breaking Changes

- Requires `@effected/npm` 0.39.0 (`peerDependencies`: `^0.39.0`), a breaking release from 0.38.1. A consumer still on 0.38.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.39.0 in the same install as this release. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

## 0.5.0

### Breaking Changes

- Requires `@effected/npm` 0.38.0 (`peerDependencies`: `^0.38.0`), a breaking release from 0.37.2. A consumer still on 0.37.2 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/npm` to 0.38.0 in the same install as this release. [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

## 0.4.0

### Breaking Changes

#### Span names carry the `effected.pnpm` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.pnpm.Module.operation`: `OverrideKey.parse` is now `effected.pnpm.OverrideKey.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.pnpm.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.3.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.2.0

### Breaking Changes

#### The `PnpmSetting` shape

- These change the `PnpmSetting` shape served by `@effected/pnpm/settings`.

- `PnpmSetting.summary` is a new required field. Code that builds a `PnpmSetting` value itself must supply it.

- `PnpmSetting.anchor` is now `Option<string>` instead of `string`. A setting that pnpm's docs give no heading is `Option.none()`, where it used to be `""`.

- An anchor is a page and heading relative to the docs root, and the page is not always under `settings/` (for example `workspaces#linkworkspacepackages` or `cli/init#initversion`). Prefix `https://pnpm.io/` to build a link.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
import { Option } from "effect";

const link = Option.map(
  PnpmSettingsCatalog.entries.fetchRetries.anchor,
  (anchor) => `https://pnpm.io/${anchor}`,
);
```

#### The catalog follows pnpm 12.24.0

- The settings catalog is reconciled with pnpm 12.24.0.

- The value types of `catalog`, `overrides`, `permissions` and `nodeLinker` are now unions that accept pnpm 12's second form. `catalog` is the name-to-range map or a section holding that map under `entries` beside `mode`, `defaultSaveTarget` and `unused`. `overrides` and `permissions` are the map or a section holding it under `rules` beside `unused` (`"warn"` or `"ignore"`). `nodeLinker` is a linker name or an object tagged by `type` with that linker's options. Code that narrowed these values to a plain record or string must handle both forms.

- `read()` no longer returns values from the global file for 29 settings pnpm 12 only reads from `pnpm-workspace.yaml` or the environment, so a global value for one of them is now ignored, as pnpm ignores it.

### Features

- Every setting has a `summary`: one plain-text sentence of at most 120 characters, for a table or a completion list. `description` stays as pnpm's markdown.
- Many settings that had an empty anchor now link to pnpm's docs.
- `PnpmSettingsCatalog.workspaceFileSettings` lists the settings pnpm reads from `pnpm-workspace.yaml`, and `PnpmSettingsCatalog.isWorkspaceFileSetting(key)` tests a key read from a file.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";

const keys = ["nodeLinker", "stateDir", "notASetting"];
keys.filter(PnpmSettingsCatalog.isWorkspaceFileSetting);
// ["nodeLinker"]
```

- New settings: `access`, `editor`, `globalPackagesConfig`, `referenceTime` and `warnUnusedOverrides`.
- `VersioningConfig.includePrivatePackages` is a new optional boolean. When `false`, `pnpm change` leaves private packages out of the packages it offers; release planning and lanes still include them.

#### Read a catalog or overrides section from the root

- `PnpmPackageMap` on the root export reads pnpm's `catalog` and `overrides` settings in either form: a plain map, or the section form with `entries` or `rules` beside its options. The root does not pull in the `./settings` catalog.

```ts
import { PnpmPackageMap } from "@effected/pnpm";
import { Result } from "effect";

const read = PnpmPackageMap.readResult({ entries: { react: "^19.0.0" }, mode: "strict" }, "catalog");
if (Result.isSuccess(read)) console.log(read.success.map, read.success.options);
```

- `PnpmPackageMap.catalog` and `.overrides` are the schemas, the same values the settings catalog serves. `read` throws and `readResult` fails with `PnpmPackageMapError` on an unknown or invalid section option.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |

## 0.1.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.1.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.35.1 | 0.35.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.1.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.1.0

### Features

#### Initial release

- `@effected/pnpm` is the kit's pnpm package: everything that is specifically pnpm's lives here, so the packages that only need npm or workspace facts no longer carry it.

#### Settings and release-age gate

- `PnpmSettings` models `pnpm-workspace.yaml` settings, with a typed `versioning()` accessor for the `versioning` block. It moved here from `@effected/workspaces`.
- `ReleaseAgeGate` and `PartialReleaseAgeGate` moved here from `@effected/npm`.
- `VersioningConfig` and `Epic` describe pnpm-native versioning, `OverrideKey` parses override keys, and `PeerDependencyRules` models `peerDependencyRules` with a `.empty` value.
- `PnpmMatcher` matches package names the way pnpm's settings do.
- `PnpmWorkspaceFile` edits `pnpm-workspace.yaml` while preserving comments and layout.

#### Lockfile documents

- `PnpmLockDocument`, `PnpmEnvDocument` and `PnpmExtension` model pnpm's lockfile and env-lockfile documents.

#### Registry and network view

- `PnpmNpmConfig` reads pnpm 12's registry, proxy and TLS settings as an `NpmConfig`. `@effected/npm` is a required peer dependency, so the `NpmConfig` it returns is the copy the caller's `NpmHttpClient` and `NpmRegistry` take. Values that come from the environment and that pnpm 12 refuses are refused here too, as `untrusted-env`.

#### Settings catalog

- The `./settings` subpath exports `PnpmSettingsCatalog`, the catalog of pnpm 12.20.0's settings, re-derived from pnpm's source.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |
